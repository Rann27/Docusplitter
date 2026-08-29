import base64
import html as html_module
import mimetypes
import posixpath
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import unquote, urlparse

from docx.oxml.ns import qn


def to_data_uri(content: bytes, mime_type: str) -> str:
    encoded = base64.b64encode(content).decode('ascii')
    return f"data:{mime_type};base64,{encoded}"


def normalize_epub_path(path: str) -> str:
    path = unquote(path or '').strip().replace('\\', '/')
    return posixpath.normpath(path).lstrip('./')


def resolve_epub_path(src: str, item_file_name: str) -> str:
    src_path = normalize_epub_path(urlparse(src).path)
    if not src_path:
        return ''

    if src_path.startswith('/'):
        return src_path.lstrip('/')

    base_dir = posixpath.dirname(normalize_epub_path(item_file_name))
    return normalize_epub_path(posixpath.join(base_dir, src_path))


def build_epub_image_map(book) -> Dict[str, Dict[str, Any]]:
    image_map: Dict[str, Dict[str, Any]] = {}

    for item in book.get_items():
        media_type = getattr(item, 'media_type', None) or ''
        file_name = getattr(item, 'file_name', '')

        if not file_name:
            continue
        if not media_type.startswith('image/'):
            continue

        key = normalize_epub_path(file_name)
        if not key:
            continue

        image_map[key] = {
            'file_name': file_name,
            'mime_type': media_type,
            'content': item.get_content(),
        }

    return image_map


def iter_epub_content_documents(book):
    try:
        import ebooklib
    except Exception:
        return []

    documents = []

    # Prioritize reading order from spine if available
    spine = getattr(book, 'spine', None)
    if spine:
        for spine_entry in spine:
            item_id = spine_entry[0] if isinstance(spine_entry, (tuple, list)) else spine_entry
            if not item_id or item_id in ('nav', 'ncx'):
                continue
            item = book.get_item_with_id(item_id)
            if item and getattr(item, 'get_type', lambda: None)() == ebooklib.ITEM_DOCUMENT:
                is_chapter = getattr(item, 'is_chapter', None)
                if callable(is_chapter) and not is_chapter():
                    continue
                documents.append(item)

        if documents:
            return documents

    for item in book.get_items_of_type(ebooklib.ITEM_DOCUMENT):
        is_chapter = getattr(item, 'is_chapter', None)
        if callable(is_chapter) and not is_chapter():
            continue
        documents.append(item)

    return documents


def extract_epub_toc(book) -> List[Dict[str, Any]]:
    """Extract and flatten Table of Contents from an EPUB book."""
    toc_list = getattr(book, 'toc', [])
    items: List[Dict[str, Any]] = []

    def _append(entry, level: int) -> None:
        title = getattr(entry, 'title', '') or ''
        href = getattr(entry, 'href', '') or ''
        if not (title or href):
            return

        parsed = urlparse(href or '')
        items.append({
            'index': len(items) + 1,
            'title': str(title).strip(),
            'href': str(href).strip(),
            'file_name': normalize_epub_path(parsed.path),
            'anchor': (parsed.fragment or '').strip(),
            'level': level,
        })

    def _recurse(entries, level=1):
        for entry in entries:
            # (Section, [children]) — a nested group; the section itself may be
            # a plain label with no href.
            if isinstance(entry, (tuple, list)):
                section, subitems = entry
                _append(section, level)
                _recurse(subitems, level + 1)
            else:
                # Link or Section — both expose .title / .href.
                _append(entry, level)

    _recurse(toc_list)
    return items


def image_name_from_src(src: str, fallback: str = 'image') -> str:
    parsed = urlparse(src or '')
    path = unquote(parsed.path or '')
    name = posixpath.basename(path)
    return name or fallback


def _inline_epub_image_reference(tag, attr_name: str, item_file_name: str, image_map: Dict[str, Dict[str, Any]]) -> None:
    src = (tag.get(attr_name) or '').strip()
    if not src:
        return

    if src.startswith('data:'):
        if not tag.get('data-filename'):
            name = image_name_from_src(tag.get('alt', '') or tag.get('aria-label', ''), fallback='image')
            tag['data-filename'] = name
            if tag.name == 'img' and not tag.get('alt'):
                tag['alt'] = name
        return

    resolved = resolve_epub_path(src, item_file_name)
    info = image_map.get(resolved) or image_map.get(normalize_epub_path(src))

    if not info:
        return

    file_name = image_name_from_src(info['file_name'])
    tag[attr_name] = to_data_uri(info['content'], info['mime_type'])
    tag['data-filename'] = file_name
    if tag.name == 'img' and not tag.get('alt'):
        tag['alt'] = file_name


def inline_epub_images_in_body(body, item_file_name: str, image_map: Dict[str, Dict[str, Any]]) -> None:
    for img in body.find_all('img'):
        _inline_epub_image_reference(img, 'src', item_file_name, image_map)

    for image in body.find_all('image'):
        for attr_name in ('href', 'xlink:href'):
            if image.get(attr_name):
                _inline_epub_image_reference(image, attr_name, item_file_name, image_map)
                break

    for svg in body.find_all('svg'):
        if svg.get('data-filename'):
            continue
        svg['data-filename'] = image_name_from_src(item_file_name, fallback='inline.svg')


def _collect_epub_node_blocks(node, norm_file: str, blocks: List[Dict[str, Any]]) -> None:
    text_block_tags = {'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote'}

    if not getattr(node, 'name', None):
        text = str(node).strip()
        if text:
            blocks.append({
                'html': f'<p>{html_module.escape(text)}</p>',
                'text': text,
                'styles': set(),
                'file_name': norm_file,
                'anchor_id': '',
            })
        return

    anchor_id = (node.get('id') or node.get('name') or '').strip()

    if node.name in text_block_tags:
        text = node.get_text(separator=' ', strip=True)
        styles = set()
        if node.name in ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']:
            styles.add(f"Heading {node.name[1]}")
        for cls in node.get('class', []):
            cls_name = str(cls).strip()
            if cls_name:
                styles.add(f"Class: {cls_name}")

        blocks.append({
            'html': str(node),
            'text': text,
            'styles': styles,
            'file_name': norm_file,
            'anchor_id': anchor_id,
        })
        return

    if node.name in {'img', 'svg'}:
        styles = set()
        for cls in node.get('class', []):
            cls_name = str(cls).strip()
            if cls_name:
                styles.add(f"Class: {cls_name}")

        blocks.append({
            'html': str(node),
            'text': '',
            'styles': styles,
            'file_name': norm_file,
            'anchor_id': anchor_id,
        })
        return

    for child in getattr(node, 'children', []):
        _collect_epub_node_blocks(child, norm_file, blocks)


def extract_epub_blocks(book, image_map: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Flatten an EPUB book into an ordered list of paragraph/heading/image blocks with file/anchor metadata."""
    from bs4 import BeautifulSoup

    blocks: List[Dict[str, Any]] = []

    for item in iter_epub_content_documents(book):
        soup = BeautifulSoup(item.get_content(), 'lxml')
        body = soup.find('body')
        if not body:
            continue
        inline_epub_images_in_body(body, item.file_name, image_map)
        norm_file = normalize_epub_path(item.file_name)

        for child in body.children:
            _collect_epub_node_blocks(child, norm_file, blocks)

    return blocks


def _md_inline_to_html(text: str) -> str:
    """Convert a line of Markdown inline syntax (bold/italic/strike/code) to safe HTML."""
    escaped = html_module.escape(text)
    escaped = re.sub(r'`([^`]+)`', r'<code>\1</code>', escaped)
    escaped = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', escaped)
    escaped = re.sub(r'__([^_]+)__', r'<strong>\1</strong>', escaped)
    escaped = re.sub(r'~~([^~]+)~~', r'<s>\1</s>', escaped)
    escaped = re.sub(r'(?<!\*)\*([^*]+)\*(?!\*)', r'<em>\1</em>', escaped)
    escaped = re.sub(r'(?<!_)_([^_]+)_(?!_)', r'<em>\1</em>', escaped)
    return escaped


def parse_markdown_blocks(text: str) -> List[Dict[str, Any]]:
    """Parse raw Markdown text into an ordered list of heading/paragraph/list/quote blocks."""
    heading_re = re.compile(r'^(#{1,6})\s+(.*)$')
    list_re = re.compile(r'^\s*(?:[-*+]|\d+\.)\s+(.*)$')
    quote_re = re.compile(r'^\s*>\s?(.*)$')

    blocks: List[Dict[str, Any]] = []
    paragraph_buf: List[str] = []
    quote_buf: List[str] = []

    def flush_paragraph():
        if paragraph_buf:
            raw = ' '.join(paragraph_buf).strip()
            paragraph_buf.clear()
            if raw:
                blocks.append({'html': f'<p>{_md_inline_to_html(raw)}</p>', 'text': raw, 'styles': set()})

    def flush_quote():
        if quote_buf:
            raw = ' '.join(quote_buf).strip()
            quote_buf.clear()
            if raw:
                blocks.append({'html': f'<blockquote>{_md_inline_to_html(raw)}</blockquote>', 'text': raw, 'styles': set()})

    for line in text.splitlines():
        stripped = line.strip()

        if not stripped:
            flush_paragraph()
            flush_quote()
            continue

        heading_match = heading_re.match(stripped)
        if heading_match:
            flush_paragraph()
            flush_quote()
            level = len(heading_match.group(1))
            raw = heading_match.group(2).strip()
            blocks.append({
                'html': f'<h{level}>{_md_inline_to_html(raw)}</h{level}>',
                'text': raw,
                'styles': {f'Heading {level}'},
            })
            continue
        quote_match = quote_re.match(line)
        if quote_match:
            flush_paragraph()
            quote_buf.append(quote_match.group(1))
            continue
        flush_quote()

        list_match = list_re.match(line)
        if list_match:
            flush_paragraph()
            raw = list_match.group(1).strip()
            blocks.append({'html': f'<li>{_md_inline_to_html(raw)}</li>', 'text': raw, 'styles': set()})
            continue

        paragraph_buf.append(stripped)

    flush_paragraph()
    flush_quote()

    return blocks


def extract_docx_run_images(run, document_part) -> List[Dict[str, Any]]:
    images: List[Dict[str, Any]] = []
    blips = run._element.xpath('.//a:blip')

    for blip in blips:
        rel_id = blip.get(qn('r:embed'))
        if not rel_id:
            continue

        image_part = document_part.related_parts.get(rel_id)
        if image_part is None:
            continue

        part_name = str(image_part.partname)
        image_name = Path(part_name).name or 'image'
        mime_type = image_part.content_type or mimetypes.guess_type(image_name)[0] or 'image/png'
        image_bytes = image_part.blob

        images.append(
            {
                'name': image_name,
                'mime_type': mime_type,
                'bytes': image_bytes,
                'data_uri': to_data_uri(image_bytes, mime_type),
            }
        )

    return images


def docx_paragraph_to_html(para) -> Tuple[str, int, int]:
    style = para.style.name if para.style else 'Normal'
    char_count = 0
    word_count = 0
    chunks: List[str] = []

    for run in para.runs:
        text = run.text or ''
        char_count += len(text)
        if text.strip():
            word_count += len(text.split())
            escaped = html_module.escape(text)
            if run.bold:
                escaped = f'<strong>{escaped}</strong>'
            if run.italic:
                escaped = f'<em>{escaped}</em>'
            if run.underline:
                escaped = f'<u>{escaped}</u>'
            if run.font.strike:
                escaped = f'<s>{escaped}</s>'
            chunks.append(escaped)

        for image in extract_docx_run_images(run, para.part):
            escaped_name = html_module.escape(image['name'])
            chunks.append(
                f'<img src="{image["data_uri"]}" alt="{escaped_name}" data-filename="{escaped_name}" />'
            )

    if not chunks:
        return '<p class="empty-para"></p>', char_count, word_count

    content = ''.join(chunks)

    if style.startswith('Heading'):
        parts = style.split()
        level_token = parts[-1] if len(parts) > 1 else '1'
        try:
            level_num = int(level_token)
            if not (1 <= level_num <= 6):
                level_num = 1
        except ValueError:
            level_num = 1

        return (
            f'<h{level_num} data-style="{html_module.escape(style)}">{content}</h{level_num}>',
            char_count,
            word_count,
        )

    return f'<p data-style="{html_module.escape(style)}">{content}</p>', char_count, word_count


def copy_run_formatting(src_run, dst_run) -> None:
    dst_run.bold = src_run.bold
    dst_run.italic = src_run.italic
    dst_run.underline = src_run.underline
    if src_run.font.strike is not None:
        dst_run.font.strike = src_run.font.strike
    if src_run.font.size:
        dst_run.font.size = src_run.font.size
    if src_run.font.name:
        dst_run.font.name = src_run.font.name


def decode_data_uri_image(data_uri: str) -> Optional[Tuple[bytes, str]]:
    match = re.match(r'^data:(?P<mime>[^;]+);base64,(?P<data>.+)$', data_uri or '', re.DOTALL)
    if not match:
        return None

    try:
        data = base64.b64decode(match.group('data'))
    except Exception:
        return None

    return data, match.group('mime')
