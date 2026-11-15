import os
import base64
import warnings
from pathlib import Path
from typing import Dict
from docx import Document
import ebooklib
from ebooklib import epub
from bs4 import BeautifulSoup, XMLParsedAsHTMLWarning
import html as html_module
from core.media_helpers import (
    build_epub_image_map,
    docx_paragraph_to_html,
    extract_epub_blocks,
    extract_epub_toc,
    inline_epub_images_in_body,
    iter_epub_content_documents,
    parse_markdown_blocks,
)
from core.pdf_analysis import analyze_pdf

# Suppress XML parsed as HTML warning for EPUB content
warnings.filterwarnings("ignore", category=XMLParsedAsHTMLWarning)


class DocumentLoader:
    """Loads and renders documents (EPUB, DOCX, TXT) to HTML."""
    
    def __init__(self):
        pass
    
    def load_document(self, file_path: str) -> Dict:
        path = Path(file_path)
        if not path.exists():
            raise FileNotFoundError(f"File not found: {file_path}")
        
        ext = path.suffix.lower()
        if ext == '.docx':
            return self._load_docx(path)
        elif ext == '.epub':
            return self._load_epub(path)
        elif ext == '.txt':
            return self._load_txt(path)
        elif ext == '.pdf':
            return self._load_pdf(path)
        elif ext == '.md':
            return self._load_md(path)
        else:
            raise ValueError(f"Unsupported file format: {ext}")
    
    def _load_docx(self, path: Path) -> Dict:
        doc = Document(path)
        html_parts = []
        styles = set()
        char_count = 0
        word_count = 0
        
        for para in doc.paragraphs:
            style = para.style.name if para.style else 'Normal'
            styles.add(style)
            para_html, para_chars, para_words = docx_paragraph_to_html(para)
            html_parts.append(para_html)
            char_count += para_chars
            word_count += para_words
        
        return {
            'type': 'docx',
            'html': '\n'.join(html_parts),
            'styles': sorted(list(styles)),
            'charCount': char_count,
            'wordCount': word_count,
            'fileName': path.name,
            'fileSize': self._format_size(path.stat().st_size)
        }
    
    def _load_epub(self, path: Path) -> Dict:
        book = epub.read_epub(path)
        image_map = build_epub_image_map(book)
        html_parts = []
        styles = set()
        char_count = 0
        word_count = 0
        block_tags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote']
        
        for item in iter_epub_content_documents(book):
            soup = BeautifulSoup(item.get_content(), 'lxml')
            body = soup.find('body')
            
            if body:
                inline_epub_images_in_body(body, item.file_name, image_map)
                text_content = body.get_text(separator=' ', strip=True)
                char_count += len(text_content)
                word_count += len(text_content.split()) if text_content else 0
                for node in body.find_all(block_tags):
                    if node.name in ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']:
                        styles.add(f"Heading {node.name[1]}")

                    for cls in node.get('class', []):
                        cls_name = str(cls).strip()
                        if cls_name:
                            styles.add(f"Class: {cls_name}")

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
        
        blocks = extract_epub_blocks(book, image_map)
        paragraphs = [{'index': i + 1, 'text': b['text']} for i, b in enumerate(blocks)]
        toc = extract_epub_toc(book)

        return {
            'type': 'epub',
            'html': '\n'.join(html_parts),
            'styles': sorted(list(styles)),
            'charCount': char_count,
            'wordCount': word_count,
            'fileName': path.name,
            'fileSize': self._format_size(path.stat().st_size),
            'paragraphs': paragraphs,
            'toc': toc,
        }
    
    def _load_txt(self, path: Path) -> Dict:
        with open(path, 'r', encoding='utf-8') as f:
            content = f.read()
        
        lines = content.split('\n')
        html_parts = []
        char_count = len(content)
        word_count = len(content.split())
        
        for i, line in enumerate(lines):
            if not line.strip():
                html_parts.append('<p class="empty-para"></p>')
            else:
                safe_line = html_module.escape(line)
                html_parts.append(f'<p data-line="{i}">{safe_line}</p>')
        
        return {
            'type': 'txt',
            'html': '\n'.join(html_parts),
            'styles': [],
            'charCount': char_count,
            'wordCount': word_count,
            'fileName': path.name,
            'fileSize': self._format_size(path.stat().st_size)
        }
    
    def _load_md(self, path: Path) -> Dict:
        with open(path, 'r', encoding='utf-8') as f:
            text = f.read()

        blocks = parse_markdown_blocks(text)
        html_parts = [b['html'] for b in blocks]
        styles = set()
        for b in blocks:
            styles.update(b['styles'])

        char_count = len(text)
        word_count = len(text.split())
        lines = [{'index': i + 1, 'text': line} for i, line in enumerate(text.splitlines())]

        return {
            'type': 'md',
            'html': '\n'.join(html_parts),
            'styles': sorted(list(styles)),
            'charCount': char_count,
            'wordCount': word_count,
            'fileName': path.name,
            'fileSize': self._format_size(path.stat().st_size),
            'lines': lines,
        }

    def _load_pdf(self, path: Path) -> Dict:
        import fitz  # PyMuPDF
        doc = fitz.open(str(path))
        pages = []
        mat = fitz.Matrix(1.0, 1.0)  # 72 DPI — fast, readable
        for page in doc:
            pix = page.get_pixmap(matrix=mat)
            img_bytes = pix.tobytes("jpeg", jpg_quality=78)
            b64 = base64.b64encode(img_bytes).decode('ascii')
            pages.append(f"data:image/jpeg;base64,{b64}")
        page_count = len(doc)
        analysis = analyze_pdf(doc)
        doc.close()
        return {
            **analysis,
            'type': 'pdf',
            'html': '',
            'styles': [],
            'charCount': 0,
            'wordCount': 0,
            'pageCount': page_count,
            'pages': pages,
            'fileName': path.name,
            'fileSize': self._format_size(path.stat().st_size),
        }

    def _format_size(self, size_bytes: int) -> str:
        for unit in ['B', 'KB', 'MB', 'GB']:
            if size_bytes < 1024.0:
                return f"{size_bytes:.1f} {unit}"
            size_bytes /= 1024.0
        return f"{size_bytes:.1f} TB"


loader = DocumentLoader()
