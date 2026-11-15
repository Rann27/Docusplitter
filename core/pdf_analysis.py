"""Text extraction and heading detection for PDF files.

PDFs carry no paragraph styles, so headings are inferred from how text is
drawn: font size relative to body text, weight, position on the page and
common chapter wording. The PDF outline (bookmarks), when present, is the
author's own heading list and is returned separately.
"""
import re
from collections import Counter
from typing import Any, Dict, List

CHAPTER_PATTERN = re.compile(
    r'^(chapter|bab|bagian|part|section|book|volume|vol\.?|prologue?|epilogue?|'
    r'prolog|epilog|interlude|afterword|foreword|preface|introduction|'
    r'pendahuluan|kata pengantar|daftar pustaka|lampiran|appendix|'
    r'references|bibliography|abstract|abstrak|conclusions?|kesimpulan)\b',
    re.IGNORECASE,
)
# Chapter openers recognisable from wording alone, for PDFs that set headings
# in the body font. Numbered keywords need the number so prose like
# "Chapter ini..." does not count.
CHAPTER_LINE_PATTERN = re.compile(
    r'^(?:(?:chapter|chap\.?|bab|part|bagian|episode|act|arc|volume|vol\.?)\s*(?:\d+|[IVXLC]+)\b'
    r'|(?:prologue?|prolog|epilogue?|epilog|interlude|intermission|afterword|foreword|preface|'
    r'kata penutup|kata pengantar|side story|short story|special story|spesial story|'
    r'extra story|bonus story)\b)',
    re.IGNORECASE,
)
# A page listing this many chapter lines is a table of contents.
TOC_PAGE_MIN_CHAPTER_LINES = 3
NUMBERED_PATTERN = re.compile(r'^(\d+(\.\d+)*\.?|[IVXLC]+\.)\s+\S')
PAGE_NUMBER_PATTERN = re.compile(r'^(page\s+|hal(aman)?\.?\s+)?[\divxlc]+(\s*(/|of|dari)\s*\d+)?$', re.IGNORECASE)

QUOTE_CHARS = '"\'“‘「『«'

MAX_HEADING_CHARS = 140
MAX_HEADING_WORDS = 20
MIN_SCORE = 3.0
MAX_LEVELS = 4


def _normalize_text(text: str) -> str:
    return re.sub(r'\s+', ' ', text).strip()


def extract_page_texts(doc) -> List[Dict[str, Any]]:
    """Text of every page for text search, one visual line per row. Pages are 1-based."""
    pages = []
    for i, page in enumerate(doc):
        lines = (_normalize_text(ln) for ln in page.get_text('text').splitlines())
        pages.append({'page': i + 1, 'text': '\n'.join(ln for ln in lines if ln)})
    return pages


def extract_outline(doc) -> List[Dict[str, Any]]:
    """The PDF's bookmarks as a flat list. Entries without a target page are dropped."""
    items = []
    for level, title, page in doc.get_toc(simple=True):
        title = _normalize_text(title or '')
        if page < 1 or not title:
            continue
        items.append({
            'index': len(items) + 1,
            'page': page,
            'text': title,
            'level': level,
        })
    return items


def _is_bold(span: Dict[str, Any]) -> bool:
    return bool(span.get('flags', 0) & 16) or bool(
        re.search(r'bold|black|heavy|semibold', span.get('font', ''), re.I)
    )


def _collect_lines(doc) -> List[Dict[str, Any]]:
    """Every visible text line with the font facts used for scoring."""
    lines = []
    for page_idx, page in enumerate(doc):
        page_width = page.rect.width or 1
        page_height = page.rect.height or 1
        data = page.get_text('dict', flags=0)
        for block_idx, block in enumerate(data.get('blocks', [])):
            if block.get('type') != 0:
                continue
            block_lines = block.get('lines', [])
            for line_idx, line in enumerate(block_lines):
                spans = [s for s in line.get('spans', []) if s.get('text', '').strip()]
                # Rotated text (margin stamps like arXiv IDs) is never a heading.
                if not spans or abs(line.get('dir', (1, 0))[1]) > 0.01:
                    continue
                x0, y0, x1, y1 = line['bbox']
                # Text hanging off the page is clipped artwork (slide effects),
                # not something the reader sees.
                bleed = 0.02
                if (y0 < -page_height * bleed or y1 > page_height * (1 + bleed)
                        or x0 < -page_width * bleed or x1 > page_width * (1 + bleed)):
                    continue
                text = _normalize_text(''.join(s['text'] for s in line['spans']))
                chars = sum(len(s['text'].strip()) for s in spans)
                # A line counts as bold only when nearly all of it is: a bold
                # lead-in word inside a paragraph line is emphasis.
                bold_chars = sum(len(s['text'].strip()) for s in spans if _is_bold(s))
                lines.append({
                    'page': page_idx + 1,
                    'block': block_idx,
                    'line': line_idx,
                    'block_line_count': len(block_lines),
                    'text': text,
                    'chars': chars,
                    'size': round(max(s['size'] for s in spans) * 2) / 2,
                    'bold': bold_chars >= chars * 0.8,
                    'y_ratio': y0 / page_height,
                    'y1_ratio': y1 / page_height,
                    'bbox': tuple(line['bbox']),
                })
    return lines


def _running_key(text: str) -> str:
    return re.sub(r'\d+', '#', text.lower())


def _running_texts(lines: List[Dict[str, Any]], page_count: int) -> set:
    """Text repeated across many pages: running headers/footers such as the
    journal name or book title. Real headings appear once."""
    pages_with: Dict[str, set] = {}
    for ln in lines:
        # Bare numbers repeat everywhere (page numbers, section numbers like the
        # "3" before "Experiments"); scoring handles them on their own.
        if PAGE_NUMBER_PATTERN.match(ln['text']):
            continue
        pages_with.setdefault(_running_key(ln['text']), set()).add(ln['page'])
    threshold = max(3, page_count * 0.2)
    return {key for key, pages in pages_with.items() if len(pages) >= threshold}


def _merge_wrapped(lines: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Join consecutive lines of one block that share a look, so a heading that
    wraps onto two lines becomes one candidate."""
    merged: List[Dict[str, Any]] = []
    for ln in lines:
        prev = merged[-1] if merged else None
        if (
            prev
            and prev['page'] == ln['page']
            and prev['block'] == ln['block']
            and prev['size'] == ln['size']
            and prev['bold'] == ln['bold']
            and len(prev['text']) + len(ln['text']) <= MAX_HEADING_CHARS
        ):
            prev['text'] = f"{prev['text']} {ln['text']}"
            prev['chars'] += ln['chars']
            prev['span_lines'] += 1
            a, b = prev['bbox'], ln['bbox']
            prev['bbox'] = (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))
            continue
        merged.append({**ln, 'span_lines': 1})
    return merged


def _overlap(a, b) -> float:
    """Shared area as a share of the smaller box."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    smaller = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return (w * h) / smaller if smaller > 0 else 0.0


def _is_layered(cand: Dict[str, Any], page_lines: List[Dict[str, Any]]) -> bool:
    """Decorative text (shadows, outlines, stacked words in slide decks) is drawn
    as several copies on top of each other; ordinary text never overlaps."""
    own = range(cand['line'], cand['line'] + cand['span_lines'])
    return any(
        not (ln['block'] == cand['block'] and ln['line'] in own)
        and _overlap(cand['bbox'], ln['bbox']) > 0.5
        for ln in page_lines
    )


def _join_stacked(found: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Join heading lines stacked directly on top of each other in one look,
    e.g. "Chapter 2" over its title, or a long title wrapped across blocks."""
    joined: List[Dict[str, Any]] = []
    for h in found:
        prev = joined[-1] if joined else None
        if (
            prev
            and prev['page'] == h['page']
            and prev['size'] == h['size']
            and prev['bold'] == h['bold']
            and 0 <= h['bbox'][1] - prev['bbox'][3] < h['size'] * 1.5
            and len(prev['text']) + len(h['text']) <= MAX_HEADING_CHARS
        ):
            a, b = prev['bbox'], h['bbox']
            prev['text'] = f"{prev['text']} {h['text']}"
            prev['bbox'] = (min(a[0], b[0]), a[1], max(a[2], b[2]), b[3])
            continue
        joined.append(dict(h))
    return joined


def _body_look(lines: List[Dict[str, Any]]):
    weights: Counter = Counter()
    for ln in lines:
        weights[(ln['size'], ln['bold'])] += ln['chars']
    return weights.most_common(1)[0][0]


def _score(cand: Dict[str, Any], body: float, body_bold: bool, block_sizes: Dict) -> float:
    text = cand['text']
    words = len(text.split())
    if len(text) > MAX_HEADING_CHARS or words > MAX_HEADING_WORDS or cand['chars'] < 2:
        return 0.0
    if PAGE_NUMBER_PATTERN.match(text):
        return 0.0

    ratio = cand['size'] / body if body else 1.0
    # Smaller than body text is a footnote, caption or reference, never a heading.
    if ratio < 0.97:
        return 0.0

    score = 0.0
    if ratio >= 1.6:
        score += 4
    elif ratio >= 1.3:
        score += 3
    elif ratio >= 1.12:
        score += 2
    elif ratio >= 1.05:
        score += 1

    # Bold only stands out when the body text itself is not bold.
    stands_out_bold = cand['bold'] and not body_bold
    if stands_out_bold:
        score += 1.5

    # A heading is its own block, or the opening line(s) of one when the
    # extractor glued it to the paragraph below.
    whole_block = cand['span_lines'] == block_sizes.get((cand['page'], cand['block']), 0)
    isolated = whole_block or cand['line'] == 0
    if whole_block:
        score += 1
    elif isolated:
        score += 0.5

    chapter_word = bool(CHAPTER_PATTERN.match(text))
    if chapter_word:
        score += 2
    elif NUMBERED_PATTERN.match(text):
        score += 1

    letters = [c for c in text if c.isalpha()]
    if len(letters) >= 3 and all(c.isupper() for c in letters):
        score += 0.5

    if cand['y_ratio'] < 0.3:
        score += 0.5

    # Body-size text needs the stronger cues to count: bold that differs from
    # the body and a line of its own, or chapter wording on a block of its own
    # ("Chapter 3" set in the body font).
    if ratio < 1.12:
        if not ((stands_out_bold and isolated) or (chapter_word and whole_block and words <= 8)):
            return 0.0

    if text.endswith(('.', ',', ';', ':')) and not NUMBERED_PATTERN.match(text):
        score -= 1.5
    if text[0].islower():
        score -= 2
    # Quoted lines are dialogue.
    if text[0] in QUOTE_CHARS:
        score -= 3
    if words > 12:
        score -= 1

    return score


def _chapter_lines(lines: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Headings found by wording and position alone: a chapter-opener line that
    is the first text on its page or a block of its own. Covers PDFs whose
    headings look exactly like body text, where font scoring sees nothing."""
    by_block: Dict[tuple, List[Dict[str, Any]]] = {}
    first_on_page: Dict[int, Dict[str, Any]] = {}
    for ln in lines:
        by_block.setdefault((ln['page'], ln['block']), []).append(ln)
        top = first_on_page.get(ln['page'])
        if top is None or ln['bbox'][1] < top['bbox'][1]:
            first_on_page[ln['page']] = ln

    found = []
    for ln in lines:
        text = ln['text']
        if len(text) > MAX_HEADING_CHARS or not CHAPTER_LINE_PATTERN.match(text):
            continue
        block = by_block[(ln['page'], ln['block'])]
        if block[0] is not ln:
            continue
        if not (first_on_page[ln['page']] is ln or len(block) == 1):
            continue

        cand = {**ln, 'span_lines': 1}
        # Long titles wrap: "chapter 27: ... Beginilah" / "Jadinya". Take the
        # next line when it is a short remainder rather than a paragraph line.
        if len(block) > 1 and not text.endswith(('.', '!', '?')):
            nxt = block[1]
            title_width = ln['bbox'][2] - ln['bbox'][0]
            next_width = nxt['bbox'][2] - nxt['bbox'][0]
            if (next_width < title_width * 0.5
                    and not nxt['text'].endswith(('.', '!', '?', '"', '”'))
                    and len(text) + len(nxt['text']) <= MAX_HEADING_CHARS):
                cand['text'] = f"{text} {nxt['text']}"
                cand['span_lines'] = 2
                b = nxt['bbox']
                cand['bbox'] = (ln['bbox'][0], ln['bbox'][1], max(ln['bbox'][2], b[2]), b[3])
        found.append(cand)

    per_page = Counter(c['page'] for c in found)
    return [c for c in found if per_page[c['page']] < TOC_PAGE_MIN_CHAPTER_LINES]


def detect_headings(doc) -> List[Dict[str, Any]]:
    """Guess headings from font statistics and chapter wording. Returns a flat
    list ordered by position."""
    page_count = len(doc)
    lines = _collect_lines(doc)
    if not lines:
        return []

    lines_by_page: Dict[int, List[Dict[str, Any]]] = {}
    for ln in lines:
        lines_by_page.setdefault(ln['page'], []).append(ln)

    body, body_bold = _body_look(lines)
    running = _running_texts(lines, page_count)
    lines = [ln for ln in lines if _running_key(ln['text']) not in running]
    if not lines:
        return []

    chapter_lines = [
        c for c in _chapter_lines(lines) if not _is_layered(c, lines_by_page[c['page']])
    ]
    taken = {
        (c['page'], c['block'], c['line'] + i)
        for c in chapter_lines for i in range(c['span_lines'])
    }
    lines = [ln for ln in lines if (ln['page'], ln['block'], ln['line']) not in taken]

    candidates = _merge_wrapped(lines)
    block_sizes: Counter = Counter()
    for cand in candidates:
        block_sizes[(cand['page'], cand['block'])] += cand['span_lines']

    found = list(chapter_lines)
    for cand in candidates:
        score = _score(cand, body, body_bold, block_sizes)
        if score >= MIN_SCORE and not _is_layered(cand, lines_by_page[cand['page']]):
            found.append({**cand, 'score': score})
    found.sort(key=lambda h: (h['page'], h['block'], h['line']))

    if not found:
        return []

    # A look shared by a large share of all lines is emphasis inside body text
    # (bold lead-ins, dialogue labels), not a heading tier.
    look_total: Counter = Counter((ln['size'], ln['bold']) for ln in lines)
    look_found: Counter = Counter((h['size'], h['bold']) for h in found)
    found = [
        h for h in found
        if look_found[(h['size'], h['bold'])] <= max(page_count * 3, 10)
        or look_total[(h['size'], h['bold'])] <= len(lines) * 0.05
    ]

    found = _join_stacked(found)

    # Rank distinct looks: bigger first, bold before regular at equal size.
    looks = sorted({(h['size'], h['bold']) for h in found}, key=lambda k: (-k[0], not k[1]))
    level_of = {look: min(i + 1, MAX_LEVELS) for i, look in enumerate(looks)}

    headings = []
    last_page_of: Dict[str, int] = {}
    for h in found:
        # Slide decks repeat a section title on every slide of that section;
        # only the first one starts a new part.
        key = h['text'].lower()
        seen_on = last_page_of.get(key)
        last_page_of[key] = h['page']
        if seen_on is not None and h['page'] - seen_on <= 1:
            continue
        headings.append({
            'index': len(headings) + 1,
            'page': h['page'],
            'text': h['text'],
            'level': level_of[(h['size'], h['bold'])],
            'size': h['size'],
            'bold': h['bold'],
        })
    return headings


def analyze_pdf(doc) -> Dict[str, Any]:
    """Everything the PDF split UI needs beyond page images, from an open PyMuPDF document."""
    page_texts = extract_page_texts(doc)
    has_text = any(p['text'] for p in page_texts)
    return {
        'pageTexts': page_texts,
        'hasTextLayer': has_text,
        'outline': extract_outline(doc),
        'headings': detect_headings(doc) if has_text else [],
    }
