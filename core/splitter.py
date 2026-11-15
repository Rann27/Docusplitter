from pathlib import Path
from typing import Dict, List, Any
from docx import Document
import html as html_module
import warnings
from core.media_helpers import (
    build_epub_image_map,
    docx_paragraph_to_html,
    extract_epub_blocks,
    extract_epub_toc,
    inline_epub_images_in_body,
    iter_epub_content_documents,
    parse_markdown_blocks,
)
from bs4 import XMLParsedAsHTMLWarning

warnings.filterwarnings("ignore", category=XMLParsedAsHTMLWarning)


class DocumentSplitter:
    """Splits documents using various methods."""
    
    def __init__(self):
        pass
    
    def split_by_n(self, file_path: str, n: int) -> Dict[str, Any]:
        path = Path(file_path)
        ext = path.suffix.lower()
        if ext == '.docx':
            return self._split_docx_by_n(path, n)
        elif ext == '.epub':
            return self._split_epub_by_n(path, n)
        elif ext == '.txt':
            return self._split_txt_by_n(path, n)
        elif ext == '.md':
            return self._split_txt_by_n(path, n)
        else:
            raise ValueError(f"Unsupported file format: {ext}")

    def split_by_markers(self, file_path: str, marker: str) -> Dict[str, Any]:
        path = Path(file_path)
        ext = path.suffix.lower()
        if not marker:
            raise ValueError("Marker string cannot be empty")
        if ext == '.docx':
            return self._split_docx_by_markers(path, marker)
        elif ext == '.epub':
            return self._split_epub_by_markers(path, marker)
        elif ext == '.txt':
            return self._split_txt_by_markers(path, marker)
        elif ext == '.md':
            return self._split_txt_by_markers(path, marker)
        else:
            raise ValueError(f"Unsupported file format: {ext}")
    
    def split_by_pages(self, file_path: str, split_points: list, labels: Dict = None) -> Dict[str, Any]:
        """Split PDF by page split points. split_points: 1-based page numbers that start a new part.
        labels: optional {start page: part name}, e.g. the heading a part was split on."""
        from pypdf import PdfReader
        path = Path(file_path)
        reader = PdfReader(str(path))
        total_pages = len(reader.pages)

        normalized = sorted(set(int(p) for p in split_points if 2 <= int(p) <= total_pages))
        all_starts = [1] + normalized

        # JSON from the frontend turns the page keys into strings.
        labels = {int(k): str(v).strip() for k, v in (labels or {}).items() if str(v).strip()}

        parts = []
        for i, start in enumerate(all_starts):
            end = all_starts[i + 1] - 1 if i + 1 < len(all_starts) else total_pages
            label = labels.get(start) or (f'Pages {start}-{end}' if end > start else f'Page {start}')
            parts.append({
                'index': i + 1,
                'startPage': start,
                'endPage': end,
                'startChar': 0,
                'endChar': 0,
                'html': '',
                'headingText': label,
                'content': (start - 1, end),  # 0-based start (inclusive), end (exclusive)
            })

        return {'parts': parts, 'totalParts': len(parts)}

    def split_by_paragraphs(self, file_path: str, split_indices: list) -> Dict[str, Any]:
        """Split EPUB by paragraph/block index (search-based). split_indices: 1-based block indices that start a new part."""
        path = Path(file_path)
        if path.suffix.lower() != '.epub':
            raise ValueError("Paragraph-based splitting is only available for EPUB files")

        import ebooklib
        from ebooklib import epub
        book = epub.read_epub(path)
        image_map = build_epub_image_map(book)
        blocks = self._extract_epub_blocks(path, image_map)
        if not blocks:
            raise ValueError("No content found in EPUB file")

        total = len(blocks)
        normalized = sorted(set(int(i) for i in split_indices if 2 <= int(i) <= total))
        all_starts = [1] + normalized

        parts_blocks = []
        for i, start in enumerate(all_starts):
            end = all_starts[i + 1] if i + 1 < len(all_starts) else total + 1
            parts_blocks.append(blocks[start - 1:end - 1])

        result_parts = self._convert_epub_block_parts(parts_blocks, path.name)
        for i, block_group in enumerate(parts_blocks):
            heading_text = next((b['text'] for b in block_group if b['text'].strip()), '')
            result_parts[i]['headingText'] = heading_text.strip()

        return {'parts': result_parts, 'totalParts': len(result_parts)}

    def split_by_toc(self, file_path: str, selected_toc_indices: list = None) -> Dict[str, Any]:
        """Split EPUB by Table of Contents. selected_toc_indices: 1-based indices of ToC items to split on."""
        path = Path(file_path)
        if path.suffix.lower() != '.epub':
            raise ValueError("Table of Contents splitting is only available for EPUB files")

        from ebooklib import epub
        book = epub.read_epub(path)
        image_map = build_epub_image_map(book)
        blocks = self._extract_epub_blocks(path, image_map)
        if not blocks:
            raise ValueError("No content found in EPUB file")

        toc_items = extract_epub_toc(book)
        if not toc_items:
            raise ValueError("No Table of Contents found in this EPUB file")

        total_blocks = len(blocks)

        # None means "not specified" -> split on every ToC entry.
        # An explicit empty list means the user deselected everything -> no split points.
        if selected_toc_indices is None:
            active_toc = toc_items
        else:
            selected_set = set(int(i) for i in selected_toc_indices)
            active_toc = [t for t in toc_items if t['index'] in selected_set]

        matched_splits = []
        for t in active_toc:
            t_file = t.get('file_name', '')
            t_anchor = t.get('anchor', '')
            title = t.get('title', '').strip()

            # A ToC entry with no href (a plain section label) points at no
            # content of its own, so it cannot start a part.
            if not t_file:
                continue

            match_idx = None
            for b_idx, b in enumerate(blocks):
                b_file = b.get('file_name', '')
                if b_file == t_file:
                    if t_anchor:
                        if b.get('anchor_id') == t_anchor:
                            match_idx = b_idx
                            break
                    else:
                        match_idx = b_idx
                        break

            if match_idx is None:
                for b_idx, b in enumerate(blocks):
                    b_file = b.get('file_name', '')
                    if b_file and (b_file.endswith(t_file) or t_file.endswith(b_file)):
                        match_idx = b_idx
                        break

            if match_idx is not None:
                matched_splits.append((match_idx, title))

        matched_splits.sort(key=lambda x: x[0])

        unique_points = []
        seen_blocks = set()
        for b_idx, title in matched_splits:
            if b_idx not in seen_blocks:
                seen_blocks.add(b_idx)
                unique_points.append((b_idx, title))

        # Content before the first split point (cover, title page, front matter)
        # still has to go somewhere. Give it its own name so it never collides
        # with the first chapter's title when renaming files by heading.
        if not unique_points:
            unique_points = [(0, path.stem)]
        elif unique_points[0][0] > 0:
            unique_points.insert(0, (0, 'Cover'))

        parts_blocks = []
        headings = []
        for i, (start_b, title) in enumerate(unique_points):
            end_b = unique_points[i + 1][0] if i + 1 < len(unique_points) else total_blocks
            if end_b > start_b:
                parts_blocks.append(blocks[start_b:end_b])
                headings.append(title)

        result_parts = self._convert_epub_block_parts(parts_blocks, path.name)
        for i, h in enumerate(headings):
            result_parts[i]['headingText'] = h

        return {'parts': result_parts, 'totalParts': len(result_parts)}

    def split_by_lines(self, file_path: str, split_indices: list) -> Dict[str, Any]:
        """Split Markdown by raw line index (search-based). split_indices: 1-based line numbers that start a new part."""
        path = Path(file_path)
        if path.suffix.lower() != '.md':
            raise ValueError("Line-based text-search splitting is only available for Markdown files")

        with open(path, 'r', encoding='utf-8') as f:
            lines = f.readlines()
        total = len(lines)
        if total == 0:
            raise ValueError("No content found in Markdown file")

        normalized = sorted(set(int(i) for i in split_indices if 2 <= int(i) <= total))
        all_starts = [1] + normalized

        parts_lines = []
        for i, start in enumerate(all_starts):
            end = all_starts[i + 1] if i + 1 < len(all_starts) else total + 1
            parts_lines.append(lines[start - 1:end - 1])

        result_parts = self._convert_txt_parts(parts_lines, path.name)
        for i, group in enumerate(parts_lines):
            heading_text = next((line.strip() for line in group if line.strip()), '')
            result_parts[i]['headingText'] = heading_text

        return {'parts': result_parts, 'totalParts': len(result_parts)}

    def split_by_style(self, file_path: str, style_name: str) -> Dict[str, Any]:
        path = Path(file_path)
        ext = path.suffix.lower()
        if not style_name:
            raise ValueError("Style name cannot be empty")
        if ext == '.docx':
            return self._split_docx_by_style(path, style_name)
        if ext == '.epub':
            return self._split_epub_by_style(path, style_name)
        if ext == '.md':
            return self._split_md_by_style(path, style_name)
        raise ValueError("Style-based splitting is only available for DOCX, EPUB, and Markdown files")
    
    # ---- N Parts ----
    
    def _split_docx_by_n(self, path: Path, n: int) -> Dict[str, Any]:
        doc = Document(path)
        paragraphs = list(doc.paragraphs)
        parts = self._split_list_by_n(paragraphs, n)
        return {'parts': self._convert_docx_parts(parts, path.name), 'totalParts': len(parts)}
    
    def _split_epub_by_n(self, path: Path, n: int) -> Dict[str, Any]:
        import ebooklib
        from ebooklib import epub
        book = epub.read_epub(path)
        image_map = build_epub_image_map(book)
        items = list(iter_epub_content_documents(book))
        parts = self._split_list_by_n(items, n)
        return {'parts': self._convert_epub_parts(parts, path.name, image_map), 'totalParts': len(parts)}
    
    def _split_txt_by_n(self, path: Path, n: int) -> Dict[str, Any]:
        with open(path, 'r', encoding='utf-8') as f:
            lines = f.readlines()
        parts = self._split_list_by_n(lines, n)
        return {'parts': self._convert_txt_parts(parts, path.name), 'totalParts': len(parts)}
    
    # ---- Markers ----
    
    def _split_docx_by_markers(self, path: Path, marker: str) -> Dict[str, Any]:
        doc = Document(path)
        parts = []
        current = []
        for para in doc.paragraphs:
            current.append(para)
            if marker in para.text:
                parts.append(current)
                current = []
        if current:
            parts.append(current)
        return {'parts': self._convert_docx_parts(parts, path.name), 'totalParts': len(parts)}
    
    def _split_epub_by_markers(self, path: Path, marker: str) -> Dict[str, Any]:
        import ebooklib
        from ebooklib import epub
        from bs4 import BeautifulSoup
        book = epub.read_epub(path)
        image_map = build_epub_image_map(book)
        parts = []
        current = []
        for item in iter_epub_content_documents(book):
            soup = BeautifulSoup(item.get_content(), 'lxml')
            text = soup.get_text()
            current.append(item)
            if marker in text:
                parts.append(current)
                current = []
        if current:
            parts.append(current)
        return {'parts': self._convert_epub_parts(parts, path.name, image_map), 'totalParts': len(parts)}
    
    def _split_txt_by_markers(self, path: Path, marker: str) -> Dict[str, Any]:
        with open(path, 'r', encoding='utf-8') as f:
            lines = f.readlines()
        parts = []
        current = []
        for line in lines:
            current.append(line)
            if marker in line:
                parts.append(current)
                current = []
        if current:
            parts.append(current)
        return {'parts': self._convert_txt_parts(parts, path.name), 'totalParts': len(parts)}
    
    # ---- Style ----
    
    def _split_docx_by_style(self, path: Path, style_name: str) -> Dict[str, Any]:
        doc = Document(path)
        parts = []
        current = []
        for para in doc.paragraphs:
            if para.style.name == style_name and current:
                parts.append(current)
                current = []
            current.append(para)
        if current:
            parts.append(current)
        result_parts = self._convert_docx_parts(parts, path.name)
        for i, part_group in enumerate(parts):
            heading_para = next((p for p in part_group if p.style.name == style_name), part_group[0])
            result_parts[i]['headingText'] = heading_para.text.strip()
        return {'parts': result_parts, 'totalParts': len(result_parts)}

    def _split_epub_by_style(self, path: Path, style_name: str) -> Dict[str, Any]:
        import ebooklib
        from ebooklib import epub

        book = epub.read_epub(path)
        image_map = build_epub_image_map(book)
        blocks = self._extract_epub_blocks(path, image_map)
        if not blocks:
            raise ValueError("No content found in EPUB file")

        style_found = any(style_name in block['styles'] for block in blocks)
        if not style_found:
            raise ValueError(f"Style not found in EPUB: {style_name}")

        parts = []
        current = []
        for block in blocks:
            if style_name in block['styles'] and current:
                parts.append(current)
                current = []
            current.append(block)

        if current:
            parts.append(current)

        result_parts = self._convert_epub_block_parts(parts, path.name)
        for i, part_group in enumerate(parts):
            heading_block = next((b for b in part_group if style_name in b['styles']), part_group[0])
            result_parts[i]['headingText'] = heading_block['text'].strip()
        return {'parts': result_parts, 'totalParts': len(result_parts)}

    def _split_md_by_style(self, path: Path, style_name: str) -> Dict[str, Any]:
        with open(path, 'r', encoding='utf-8') as f:
            text = f.read()

        blocks = parse_markdown_blocks(text)
        if not blocks:
            raise ValueError("No content found in Markdown file")

        style_found = any(style_name in block['styles'] for block in blocks)
        if not style_found:
            raise ValueError(f"Style not found in Markdown file: {style_name}")

        parts = []
        current = []
        for block in blocks:
            if style_name in block['styles'] and current:
                parts.append(current)
                current = []
            current.append(block)

        if current:
            parts.append(current)

        result_parts = self._convert_epub_block_parts(parts, path.name)
        for i, part_group in enumerate(parts):
            heading_block = next((b for b in part_group if style_name in b['styles']), part_group[0])
            result_parts[i]['headingText'] = heading_block['text'].strip()
        return {'parts': result_parts, 'totalParts': len(result_parts)}

    # ---- Helpers ----
    
    def _split_list_by_n(self, items: List[Any], n: int) -> List[List[Any]]:
        if n < 2:
            raise ValueError("Number of parts must be at least 2")
        if n > 999:
            raise ValueError("Number of parts must be at most 999")

        total = len(items)
        size = total // n
        remainder = total % n
        parts = []
        start = 0
        for i in range(n):
            extra = 1 if i < remainder else 0
            end = start + size + extra
            parts.append(items[start:end])
            start = end
        return parts
    
    def _convert_docx_parts(self, parts: List[List], filename: str) -> List[Dict]:
        result = []
        char_offset = 0
        for i, part in enumerate(parts):
            html_parts = []
            char_count = 0
            for para in part:
                para_html, para_chars, _ = docx_paragraph_to_html(para)
                html_parts.append(para_html)
                char_count += para_chars
            result.append({
                'index': i + 1,
                'startChar': char_offset,
                'endChar': char_offset + char_count,
                'html': '\n'.join(html_parts),
                'content': part
            })
            char_offset += char_count
        return result
    
    def _convert_epub_parts(self, parts: List[List], filename: str, image_map: Dict[str, Dict[str, Any]]) -> List[Dict]:
        from bs4 import BeautifulSoup
        result = []
        char_offset = 0
        for i, part in enumerate(parts):
            html_parts = []
            char_count = 0
            for item in part:
                soup = BeautifulSoup(item.get_content(), 'lxml')
                body = soup.find('body')
                if body:
                    inline_epub_images_in_body(body, item.file_name, image_map)
                    text_content = body.get_text(separator=' ', strip=True)
                    char_count += len(text_content)
                    for child in body.children:
                        if getattr(child, 'name', None):
                            if child.name in ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'section', 'article', 'blockquote', 'ul', 'ol', 'li']:
                                html_parts.append(str(child))
                            else:
                                html_parts.append(str(child))
                        else:
                            text = str(child).strip()
                            if text:
                                html_parts.append(f'<p>{html_module.escape(text)}</p>')
            result.append({
                'index': i + 1,
                'startChar': char_offset,
                'endChar': char_offset + char_count,
                'html': '\n'.join(html_parts),
                'content': part
            })
            char_offset += char_count
        return result

    def _extract_epub_blocks(self, path: Path, image_map: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
        import ebooklib
        from ebooklib import epub
        book = epub.read_epub(path)
        return extract_epub_blocks(book, image_map)

    def _convert_epub_block_parts(self, parts: List[List[Dict[str, Any]]], filename: str) -> List[Dict]:
        result = []
        char_offset = 0
        for i, part in enumerate(parts):
            html_parts = []
            char_count = 0
            for block in part:
                html_parts.append(block['html'])
                char_count += len(block['text'])

            result.append({
                'index': i + 1,
                'startChar': char_offset,
                'endChar': char_offset + char_count,
                'html': '\n'.join(html_parts),
                'content': part,
            })
            char_offset += char_count

        return result
    
    def _convert_txt_parts(self, parts: List[List], filename: str) -> List[Dict]:
        result = []
        char_offset = 0
        for i, part in enumerate(parts):
            html_parts = []
            char_count = 0
            for line_num, line in enumerate(part):
                text = line.rstrip('\n')
                char_count += len(text)
                if not text.strip():
                    html_parts.append('<p class="empty-para"></p>')
                else:
                    safe_text = html_module.escape(text)
                    html_parts.append(f'<p data-line="{line_num}">{safe_text}</p>')
            result.append({
                'index': i + 1,
                'startChar': char_offset,
                'endChar': char_offset + char_count,
                'html': '\n'.join(html_parts),
                'content': part
            })
            char_offset += char_count
        return result


splitter = DocumentSplitter()
