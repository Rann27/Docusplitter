from io import BytesIO
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import ebooklib
from bs4 import BeautifulSoup, NavigableString, Tag
from docx import Document
from docx.image.exceptions import UnrecognizedImageError
from docx.shared import Inches
from ebooklib import epub
from PIL import Image, UnidentifiedImageError

from core.media_helpers import (
    copy_run_formatting,
    decode_data_uri_image,
    extract_docx_run_images,
    image_name_from_src,
)


class DocumentExporter:
    """Exports document parts to various formats."""

    def __init__(self):
        pass

    def save_split(
        self,
        file_path: str,
        method: str,
        params: Dict[str, Any],
        output_format: str,
        output_path: str,
    ) -> Dict[str, Any]:
        """
        Save split document parts to files.

        Args:
            file_path: Original document path
            method: Split method used ('n_parts', 'markers', 'style')
            params: Split parameters
            output_format: Output format ('docx', 'epub', 'txt', 'same')
            output_path: Output directory path

        Returns:
            {
                'success': bool,
                'files': List[str],
                'error': Optional[str]
            }
        """
        try:
            from core.splitter import splitter

            if method == 'n_parts':
                result = splitter.split_by_n(file_path, params['n'])
            elif method == 'markers':
                result = splitter.split_by_markers(file_path, params['marker'])
            elif method == 'style':
                result = splitter.split_by_style(file_path, params['style'])
            elif method == 'pages':
                result = splitter.split_by_pages(
                    file_path, params.get('splitPoints', []), params.get('splitLabels')
                )
            elif method == 'paragraphs':
                result = splitter.split_by_paragraphs(file_path, params.get('splitPoints', []))
            elif method == 'lines':
                result = splitter.split_by_lines(file_path, params.get('splitPoints', []))
            elif method == 'toc':
                result = splitter.split_by_toc(file_path, params.get('selectedTocIndices', []))
            else:
                return {
                    'success': False,
                    'files': [],
                    'error': f'Unknown split method: {method}',
                }

            original_path = Path(file_path)
            if output_format == 'same':
                output_format = original_path.suffix[1:]

            output_dir = Path(output_path)
            output_dir.mkdir(parents=True, exist_ok=True)

            epub_txt_add_blank_line = bool(params.get('epubTxtAddBlankLine', False))
            rename_by_heading = bool(params.get('renameByHeading', False))
            add_prefix_number = bool(params.get('addPrefixNumber', False))

            files: List[str] = []
            base_name = original_path.stem
            total_parts = len(result['parts'])
            pad_width = len(str(total_parts))
            used_filenames = set()

            for part in result['parts']:
                if rename_by_heading and part.get('headingText'):
                    safe_name = self._sanitize_filename(part['headingText'])
                    if safe_name:
                        if add_prefix_number:
                            prefix = str(part['index']).zfill(pad_width)
                            part_filename = f"{prefix}_{safe_name}.{output_format}"
                        else:
                            part_filename = f"{safe_name}.{output_format}"
                    else:
                        part_filename = f"{base_name}_part{part['index']}.{output_format}"
                else:
                    part_filename = f"{base_name}_part{part['index']}.{output_format}"

                # Two parts can legitimately carry the same heading (e.g. repeated
                # "Interlude" chapters). Without this, the later part would silently
                # overwrite the earlier one and content would be lost.
                part_filename = self._deduplicate_filename(part_filename, used_filenames)
                part_path = output_dir / part_filename

                if output_format == 'docx':
                    self._export_part_docx(part, original_path, part_path)
                elif output_format == 'epub':
                    self._export_part_epub(part, original_path, part_path)
                elif output_format == 'txt':
                    self._export_part_txt(
                        part,
                        original_path,
                        part_path,
                        epub_txt_add_blank_line=epub_txt_add_blank_line,
                    )
                elif output_format == 'md':
                    self._export_part_md(part, original_path, part_path)
                elif output_format == 'pdf':
                    self._export_part_pdf(part, original_path, part_path)
                else:
                    return {
                        'success': False,
                        'files': [],
                        'error': f'Unsupported output format: {output_format}',
                    }

                files.append(str(part_path))

            return {'success': True, 'files': files, 'error': None}

        except Exception as e:
            return {'success': False, 'files': [], 'error': str(e)}

    def _export_part_docx(self, part: Dict, original_path: Path, output_path: Path):
        """Export part to DOCX format while preserving images where possible."""
        doc = Document()

        content = part.get('content') or []
        if content and hasattr(content[0], 'runs'):
            for para in content:
                self._copy_docx_paragraph_with_images(doc, para)
        else:
            self._append_html_to_docx(doc, part.get('html', ''))

        doc.save(output_path)

    def _copy_docx_paragraph_with_images(self, doc: Document, para):
        new_para = doc.add_paragraph()

        try:
            if para.style is not None:
                new_para.style = para.style
        except Exception:
            pass

        if not para.runs:
            if para.text:
                new_para.add_run(para.text)
            return

        for run in para.runs:
            if run.text:
                new_run = new_para.add_run(run.text)
                copy_run_formatting(run, new_run)

            for image in extract_docx_run_images(run, para.part):
                image_run = new_para.add_run()
                try:
                    self._add_picture_bytes_to_run(
                        image_run, image['bytes'], image.get('mime_type', 'image/png')
                    )
                except (UnrecognizedImageError, ZeroDivisionError, ValueError, OSError):
                    # One malformed image must not abort the whole export.
                    image_run.add_text(f"[Image unavailable: {image.get('name', 'image')}]")

    def _append_html_to_docx(self, doc: Document, html_fragment: str):
        soup = BeautifulSoup(f'<body>{html_fragment}</body>', 'lxml')
        body = soup.find('body')
        if not body:
            return

        for child in body.children:
            self._append_html_node_to_docx(doc, child)

    def _append_html_node_to_docx(self, doc: Document, node):
        block_tags = {'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote'}
        container_tags = {'div', 'section', 'article', 'ul', 'ol'}

        if isinstance(node, NavigableString):
            text = str(node).strip()
            if text:
                doc.add_paragraph(text)
            return

        if not isinstance(node, Tag):
            return

        name = node.name.lower()
        if name == 'svg' and node.find('image'):
            para = doc.add_paragraph()
            for image in node.find_all('image'):
                self._add_image_tag_to_run(para.add_run(), image, para)
            return

        if name in {'img', 'image', 'svg'}:
            para = doc.add_paragraph()
            run = para.add_run()
            self._add_image_tag_to_run(run, node, para)
            return

        if name in block_tags:
            para = doc.add_paragraph()
            if name.startswith('h') and len(name) == 2 and name[1].isdigit():
                try:
                    para.style = f'Heading {int(name[1])}'
                except Exception:
                    pass
            self._append_inline_html_to_paragraph(para, node)
            return

        if name in container_tags:
            for child in node.children:
                self._append_html_node_to_docx(doc, child)
            return

        for child in node.children:
            self._append_html_node_to_docx(doc, child)

    def _append_inline_html_to_paragraph(self, para, node, formatting: Optional[Dict[str, Any]] = None):
        block_tags = {'p', 'div', 'section', 'article', 'ul', 'ol', 'li', 'blockquote'}
        formatting = formatting or {}

        for child in node.children:
            if isinstance(child, NavigableString):
                text = str(child)
                if text:
                    self._add_formatted_text_run(para, text, formatting)
                continue

            if not isinstance(child, Tag):
                continue

            if child.name.lower() == 'svg' and child.find('image'):
                for image in child.find_all('image'):
                    run = para.add_run()
                    self._add_image_tag_to_run(run, image, para)
                continue

            if child.name.lower() in {'img', 'image', 'svg'}:
                run = para.add_run()
                self._add_image_tag_to_run(run, child, para)
                continue

            if child.name.lower() == 'br':
                para.add_run().add_break()
                continue

            if child.name.lower() in block_tags:
                text = child.get_text(separator=' ', strip=True)
                if text:
                    self._add_formatted_text_run(para, text, formatting)
                for img in child.find_all('img'):
                    run = para.add_run()
                    self._add_image_tag_to_run(run, img, para)
                for svg_image in child.find_all('image'):
                    run = para.add_run()
                    self._add_image_tag_to_run(run, svg_image, para)
                continue

            self._append_inline_html_to_paragraph(
                para,
                child,
                self._merge_inline_formatting(formatting, child),
            )

    def _add_formatted_text_run(self, para, text: str, formatting: Dict[str, Any]):
        run = para.add_run(text)
        if formatting.get('bold') is not None:
            run.bold = formatting['bold']
        if formatting.get('italic') is not None:
            run.italic = formatting['italic']
        if formatting.get('underline') is not None:
            run.underline = formatting['underline']
        if formatting.get('strike') is not None:
            run.font.strike = formatting['strike']
        if formatting.get('superscript') is not None:
            run.font.superscript = formatting['superscript']
        if formatting.get('subscript') is not None:
            run.font.subscript = formatting['subscript']
        return run

    def _merge_inline_formatting(self, parent: Dict[str, Any], tag: Tag) -> Dict[str, Any]:
        formatting = dict(parent)
        name = tag.name.lower()

        if name in {'strong', 'b'}:
            formatting['bold'] = True
        elif name in {'em', 'i', 'cite', 'var'}:
            formatting['italic'] = True
        elif name == 'u':
            formatting['underline'] = True
        elif name in {'s', 'strike', 'del'}:
            formatting['strike'] = True
        elif name == 'sup':
            formatting['superscript'] = True
            formatting['subscript'] = False
        elif name == 'sub':
            formatting['subscript'] = True
            formatting['superscript'] = False

        style = (tag.get('style') or '').lower()
        if style:
            if 'font-weight' in style:
                weight = self._css_value(style, 'font-weight')
                if weight in {'bold', 'bolder'}:
                    formatting['bold'] = True
                elif weight in {'normal', 'lighter'}:
                    formatting['bold'] = False
                elif weight and weight.isdigit():
                    formatting['bold'] = int(weight) >= 600

            font_style = self._css_value(style, 'font-style')
            if font_style in {'italic', 'oblique'}:
                formatting['italic'] = True
            elif font_style == 'normal':
                formatting['italic'] = False

            decoration = self._css_value(style, 'text-decoration') or self._css_value(style, 'text-decoration-line')
            if decoration:
                if 'underline' in decoration:
                    formatting['underline'] = True
                if 'line-through' in decoration:
                    formatting['strike'] = True
                if decoration == 'none':
                    formatting['underline'] = False
                    formatting['strike'] = False

            vertical_align = self._css_value(style, 'vertical-align')
            if vertical_align == 'super':
                formatting['superscript'] = True
                formatting['subscript'] = False
            elif vertical_align == 'sub':
                formatting['subscript'] = True
                formatting['superscript'] = False

        return formatting

    def _css_value(self, style: str, property_name: str) -> str:
        for declaration in style.split(';'):
            if ':' not in declaration:
                continue
            name, value = declaration.split(':', 1)
            if name.strip() == property_name:
                return value.strip()
        return ''

    def _add_image_tag_to_run(self, run, img_tag: Tag, para=None):
        image_payload = self._extract_image_payload_from_tag(img_tag)
        if not image_payload:
            if img_tag.name and img_tag.name.lower() == 'svg':
                image_payload = self._extract_inline_svg_payload(img_tag)

        if not image_payload:
            self._add_missing_image_placeholder(run, img_tag)
            return

        image_bytes, mime_type = image_payload
        image_bytes = self._prepare_image_for_docx(image_bytes, mime_type)
        if not image_bytes:
            self._add_missing_image_placeholder(run, img_tag)
            return

        try:
            self._add_picture_bytes_to_run(run, image_bytes, mime_type)
        except (UnrecognizedImageError, ZeroDivisionError, ValueError, OSError):
            self._add_missing_image_placeholder(run, img_tag)

    def _add_picture_bytes_to_run(self, run, image_bytes: bytes, mime_type: str):
        width, height = self._docx_safe_image_size(image_bytes, mime_type)

        # Passing BOTH dimensions makes python-docx use them as-is. If either is
        # omitted it derives the missing one from the image's native size, which
        # is px / dpi — and images with a 0 dpi header make that raise
        # ZeroDivisionError.
        if width is not None and height is not None:
            run.add_picture(BytesIO(image_bytes), width=width, height=height)
        else:
            run.add_picture(BytesIO(image_bytes), width=width or Inches(6.0))

    def _docx_safe_image_size(self, image_bytes: bytes, mime_type: str):
        """Return an (width, height) pair fitted to the page, or (None, None) if unknown."""
        max_width_in = 6.0
        max_height_in = 8.0

        try:
            with Image.open(BytesIO(image_bytes)) as img:
                pixel_width, pixel_height = img.size
                dpi = img.info.get('dpi') or (96, 96)
                dpi_x = dpi[0] if dpi and dpi[0] else 96
                dpi_y = dpi[1] if dpi and len(dpi) > 1 and dpi[1] else dpi_x
        except (UnidentifiedImageError, OSError, ValueError):
            return None, None

        if pixel_width <= 0 or pixel_height <= 0:
            return None, None

        native_width_in = pixel_width / dpi_x
        native_height_in = pixel_height / dpi_y
        scale = min(max_width_in / native_width_in, max_height_in / native_height_in, 1.0)

        return (
            Inches(max(0.1, native_width_in * scale)),
            Inches(max(0.1, native_height_in * scale)),
        )

    def _extract_image_payload_from_tag(self, img_tag: Tag) -> Optional[Tuple[bytes, str]]:
        src = (
            (img_tag.get('src') or '').strip()
            or (img_tag.get('href') or '').strip()
            or (img_tag.get('xlink:href') or '').strip()
        )
        if not src:
            return None

        data_uri = decode_data_uri_image(src)
        if data_uri:
            return data_uri

        path = Path(src)
        if path.exists() and path.is_file():
            content = path.read_bytes()
            mime_type = 'image/png'
            guessed = path.suffix.lower()
            if guessed:
                mime_type = {
                    '.jpg': 'image/jpeg',
                    '.jpeg': 'image/jpeg',
                    '.png': 'image/png',
                    '.gif': 'image/gif',
                    '.webp': 'image/webp',
                    '.bmp': 'image/bmp',
                    '.svg': 'image/svg+xml',
                }.get(guessed, 'image/png')
            return content, mime_type

        return None

    def _extract_inline_svg_payload(self, svg_tag: Tag) -> Optional[Tuple[bytes, str]]:
        svg_markup = str(svg_tag).strip()
        if not svg_markup:
            return None
        return svg_markup.encode('utf-8'), 'image/svg+xml'

    def _prepare_image_for_docx(self, image_bytes: bytes, mime_type: str) -> Optional[bytes]:
        mime_type = (mime_type or '').lower()

        if mime_type == 'image/svg+xml':
            return self._svg_to_png(image_bytes)

        if mime_type in {'image/png', 'image/jpeg', 'image/jpg', 'image/bmp', 'image/gif', 'image/tiff'}:
            return image_bytes

        converted = self._raster_to_png(image_bytes)
        return converted or image_bytes

    def _svg_to_png(self, image_bytes: bytes) -> Optional[bytes]:
        try:
            import cairosvg

            return cairosvg.svg2png(bytestring=image_bytes)
        except Exception:
            return self._simple_svg_to_png(image_bytes)

    def _simple_svg_to_png(self, image_bytes: bytes) -> Optional[bytes]:
        try:
            import re
            import xml.etree.ElementTree as ET
            from PIL import ImageColor, ImageDraw

            root = ET.fromstring(image_bytes)

            def strip_ns(tag: str) -> str:
                return tag.rsplit('}', 1)[-1].lower()

            def parse_length(value, default):
                if value is None:
                    return default
                match = re.search(r'-?\d+(?:\.\d+)?', str(value))
                return float(match.group(0)) if match else default

            def parse_color(value, default=None):
                value = (value or '').strip()
                if not value or value.lower() == 'none':
                    return default
                try:
                    return ImageColor.getrgb(value)
                except ValueError:
                    return default

            width = parse_length(root.get('width'), 300)
            height = parse_length(root.get('height'), 150)
            if root.get('viewBox') and (not root.get('width') or not root.get('height')):
                nums = [float(n) for n in re.findall(r'-?\d+(?:\.\d+)?', root.get('viewBox'))]
                if len(nums) == 4:
                    width, height = nums[2], nums[3]

            width = max(1, int(round(width)))
            height = max(1, int(round(height)))
            image = Image.new('RGBA', (width, height), (255, 255, 255, 0))
            draw = ImageDraw.Draw(image)

            for elem in root.iter():
                tag = strip_ns(elem.tag)
                fill = parse_color(elem.get('fill'), (0, 0, 0))
                stroke = parse_color(elem.get('stroke'))
                stroke_width = max(1, int(round(parse_length(elem.get('stroke-width'), 1))))

                if tag == 'rect':
                    x = parse_length(elem.get('x'), 0)
                    y = parse_length(elem.get('y'), 0)
                    w = parse_length(elem.get('width'), 0)
                    h = parse_length(elem.get('height'), 0)
                    draw.rectangle([x, y, x + w, y + h], fill=fill, outline=stroke, width=stroke_width)
                elif tag == 'circle':
                    cx = parse_length(elem.get('cx'), 0)
                    cy = parse_length(elem.get('cy'), 0)
                    r = parse_length(elem.get('r'), 0)
                    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=stroke, width=stroke_width)
                elif tag == 'ellipse':
                    cx = parse_length(elem.get('cx'), 0)
                    cy = parse_length(elem.get('cy'), 0)
                    rx = parse_length(elem.get('rx'), 0)
                    ry = parse_length(elem.get('ry'), 0)
                    draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=fill, outline=stroke, width=stroke_width)
                elif tag == 'line':
                    coords = [
                        parse_length(elem.get('x1'), 0),
                        parse_length(elem.get('y1'), 0),
                        parse_length(elem.get('x2'), 0),
                        parse_length(elem.get('y2'), 0),
                    ]
                    draw.line(coords, fill=stroke or fill, width=stroke_width)
                elif tag in {'polyline', 'polygon'}:
                    nums = [float(n) for n in re.findall(r'-?\d+(?:\.\d+)?', elem.get('points') or '')]
                    points = list(zip(nums[0::2], nums[1::2]))
                    if len(points) >= 2:
                        if tag == 'polygon':
                            draw.polygon(points, fill=fill, outline=stroke)
                        else:
                            draw.line(points, fill=stroke or fill, width=stroke_width)

            output = BytesIO()
            image.save(output, format='PNG')
            return output.getvalue()
        except Exception:
            return None

    def _raster_to_png(self, image_bytes: bytes) -> Optional[bytes]:
        try:
            with Image.open(BytesIO(image_bytes)) as img:
                if img.mode not in ('RGB', 'RGBA'):
                    img = img.convert('RGBA')
                output = BytesIO()
                img.save(output, format='PNG')
                return output.getvalue()
        except (UnidentifiedImageError, OSError):
            return None

    def _add_missing_image_placeholder(self, run, img_tag: Tag) -> None:
        name = self._image_name_from_any_image_tag(img_tag)
        run.add_text(f'[Image unavailable: {name}]')

    def _export_part_epub(self, part: Dict, original_path: Path, output_path: Path):
        """Export part to EPUB format while preserving inline images in HTML."""
        metadata = {'title': None, 'creator': None, 'language': 'en'}
        cover_item = None

        if original_path.suffix.lower() == '.epub':
            source_book = epub.read_epub(original_path)
            title_meta = source_book.get_metadata('DC', 'title')
            creator_meta = source_book.get_metadata('DC', 'creator')
            language_meta = source_book.get_metadata('DC', 'language')

            metadata['title'] = title_meta[0][0] if title_meta else None
            metadata['creator'] = creator_meta[0][0] if creator_meta else None
            metadata['language'] = language_meta[0][0] if language_meta else 'en'

            cover_items = [
                item for item in source_book.get_items() if item.get_type() == ebooklib.ITEM_COVER
            ]
            cover_item = cover_items[0] if cover_items else None

        new_book = epub.EpubBook()

        title = metadata['title'] or original_path.stem
        new_book.set_title(f"{title} - Part {part['index']}")
        if metadata['creator']:
            new_book.add_author(metadata['creator'])
        if metadata['language']:
            new_book.set_language(metadata['language'])

        if cover_item is not None:
            new_book.set_cover(cover_item.file_name, cover_item.content)

        content_html = (
            f'<html><head><title>Part {part["index"]}</title></head>'
            f'<body>{part.get("html", "")}</body></html>'
        )
        chapter = epub.EpubHtml(
            title=f'Part {part["index"]}',
            file_name=f'part{part["index"]}.xhtml',
            content=content_html,
        )

        new_book.add_item(chapter)
        new_book.add_item(epub.EpubNcx())
        new_book.add_item(epub.EpubNav())
        new_book.spine = ['nav', chapter]
        new_book.toc = (chapter,)

        epub.write_epub(output_path, new_book, {})

    def _export_part_txt(
        self,
        part: Dict,
        original_path: Path,
        output_path: Path,
        epub_txt_add_blank_line: bool = False,
    ):
        """Export part to TXT format with image placeholders."""
        html_fragment = part.get('html', '')
        lines = self._html_to_txt_lines(html_fragment)

        if not lines:
            lines = self._fallback_txt_lines(part)

        joiner = '\n\n' if original_path.suffix.lower() == '.epub' and epub_txt_add_blank_line else '\n'
        content = joiner.join(lines)
        with open(output_path, 'w', encoding='utf-8') as f:
            f.write(content)

    def _fallback_txt_lines(self, part: Dict) -> List[str]:
        lines: List[str] = []
        for item in part.get('content', []):
            if hasattr(item, 'text'):
                lines.append(item.text)
            elif hasattr(item, 'get_content'):
                soup = BeautifulSoup(item.get_content(), 'lxml')
                lines.append(soup.get_text(separator='\n', strip=True))
            elif isinstance(item, dict):
                lines.append(str(item.get('text', '')))
            else:
                lines.append(str(item).rstrip('\n'))

        return lines

    def _html_to_txt_lines(self, html_fragment: str) -> List[str]:
        if not html_fragment.strip():
            return []

        soup = BeautifulSoup(f'<body>{html_fragment}</body>', 'lxml')
        body = soup.find('body')
        if not body:
            return []

        lines: List[str] = []
        for child in body.children:
            self._collect_txt_lines(child, lines)

        return [line for line in (line.strip() for line in lines) if line]

    def _collect_txt_lines(self, node, lines: List[str]):
        block_tags = {'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote'}
        container_tags = {'div', 'section', 'article', 'ul', 'ol'}

        if isinstance(node, NavigableString):
            text = ' '.join(str(node).split())
            if text:
                lines.append(text)
            return

        if not isinstance(node, Tag):
            return

        name = node.name.lower()
        if name in {'img', 'image', 'svg'}:
            lines.append(self._image_placeholder_from_tag(node))
            return

        if name in block_tags:
            line = self._inline_text_with_placeholders(node)
            if line:
                lines.append(line)
            return

        if name in container_tags:
            for child in node.children:
                self._collect_txt_lines(child, lines)
            return

        for child in node.children:
            self._collect_txt_lines(child, lines)

    def _inline_text_with_placeholders(self, node: Tag) -> str:
        parts: List[str] = []

        for child in node.children:
            if isinstance(child, NavigableString):
                text = ' '.join(str(child).split())
                if text:
                    parts.append(text)
                continue

            if not isinstance(child, Tag):
                continue

            if child.name.lower() in {'img', 'image', 'svg'}:
                parts.append(self._image_placeholder_from_tag(child))
                continue

            nested = self._inline_text_with_placeholders(child)
            if nested:
                parts.append(nested)

        return ' '.join(part for part in parts if part).strip()

    def _export_part_md(self, part: Dict, original_path: Path, output_path: Path):
        """Export part to Markdown format, preserving headings and inline formatting."""
        html_fragment = part.get('html', '')
        lines = self._html_to_md_lines(html_fragment)

        if not lines:
            lines = self._fallback_txt_lines(part)

        content = '\n\n'.join(lines)
        with open(output_path, 'w', encoding='utf-8') as f:
            f.write(content)

    def _html_to_md_lines(self, html_fragment: str) -> List[str]:
        if not html_fragment.strip():
            return []

        soup = BeautifulSoup(f'<body>{html_fragment}</body>', 'lxml')
        body = soup.find('body')
        if not body:
            return []

        lines: List[str] = []
        for child in body.children:
            self._collect_md_lines(child, lines)

        return [line for line in (line.strip() for line in lines) if line]

    def _collect_md_lines(self, node, lines: List[str]):
        block_tags = {'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote'}
        container_tags = {'div', 'section', 'article', 'ul', 'ol'}

        if isinstance(node, NavigableString):
            text = ' '.join(str(node).split())
            if text:
                lines.append(text)
            return

        if not isinstance(node, Tag):
            return

        name = node.name.lower()
        if name in {'img', 'image', 'svg'}:
            lines.append(self._image_placeholder_from_tag(node))
            return

        if name in block_tags:
            line = self._inline_markdown_with_placeholders(node)
            if line:
                if name.startswith('h') and len(name) == 2 and name[1].isdigit():
                    level = min(6, max(1, int(name[1])))
                    line = f"{'#' * level} {line}"
                elif name == 'blockquote':
                    line = f'> {line}'
                elif name == 'li':
                    line = f'- {line}'
                lines.append(line)
            return

        if name in container_tags:
            for child in node.children:
                self._collect_md_lines(child, lines)
            return

        for child in node.children:
            self._collect_md_lines(child, lines)

    def _inline_markdown_with_placeholders(self, node: Tag) -> str:
        parts: List[str] = []

        for child in node.children:
            if isinstance(child, NavigableString):
                text = ' '.join(str(child).split())
                if text:
                    parts.append(text)
                continue

            if not isinstance(child, Tag):
                continue

            name = child.name.lower()

            if name in {'img', 'image', 'svg'}:
                parts.append(self._image_placeholder_from_tag(child))
                continue

            if name == 'br':
                parts.append('  \n')
                continue

            nested = self._inline_markdown_with_placeholders(child)
            if not nested:
                continue

            if name in {'strong', 'b'}:
                nested = f'**{nested}**'
            elif name in {'em', 'i', 'cite', 'var'}:
                nested = f'*{nested}*'
            elif name in {'s', 'strike', 'del'}:
                nested = f'~~{nested}~~'
            elif name == 'u':
                nested = f'<u>{nested}</u>'
            elif name == 'sup':
                nested = f'<sup>{nested}</sup>'
            elif name == 'sub':
                nested = f'<sub>{nested}</sub>'

            parts.append(nested)

        return ' '.join(part for part in parts if part).strip()

    def _export_part_pdf(self, part: Dict, original_path: Path, output_path: Path):
        """Export a page range from the original PDF, preserving all content."""
        from pypdf import PdfReader, PdfWriter
        reader = PdfReader(str(original_path))
        writer = PdfWriter()
        start_0based, end_exclusive = part['content']  # 0-based start, exclusive end
        for page_num in range(start_0based, end_exclusive):
            writer.add_page(reader.pages[page_num])
        with open(output_path, 'wb') as f:
            writer.write(f)

    def _deduplicate_filename(self, filename: str, used: set) -> str:
        """Return a filename not already in `used`, appending _2, _3, ... as needed."""
        key = filename.lower()
        if key not in used:
            used.add(key)
            return filename

        stem, dot, ext = filename.rpartition('.')
        if not dot:
            stem, ext = filename, ''

        counter = 2
        while True:
            candidate = f"{stem}_{counter}.{ext}" if ext else f"{stem}_{counter}"
            if candidate.lower() not in used:
                used.add(candidate.lower())
                return candidate
            counter += 1

    def _sanitize_filename(self, text: str, max_length: int = 80) -> str:
        import re
        sanitized = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '', text)
        sanitized = re.sub(r'\s+', ' ', sanitized).strip(' .')
        return sanitized[:max_length]

    def _image_placeholder_from_tag(self, img_tag: Tag) -> str:
        name = self._image_name_from_any_image_tag(img_tag)
        return f'Image PlaceHolder: {name}'

    def _image_name_from_any_image_tag(self, img_tag: Tag) -> str:
        src = (
            (img_tag.get('src') or '').strip()
            or (img_tag.get('href') or '').strip()
            or (img_tag.get('xlink:href') or '').strip()
        )
        name = (
            (img_tag.get('data-filename') or '').strip()
            or (img_tag.get('alt') or '').strip()
            or (img_tag.get('aria-label') or '').strip()
            or image_name_from_src(src, fallback='image')
        )

        return Path(name).name if name else 'image'


# Global instance
exporter = DocumentExporter()
