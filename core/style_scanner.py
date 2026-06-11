from pathlib import Path
from typing import List
import warnings
from docx import Document
from ebooklib import epub
from bs4 import BeautifulSoup, XMLParsedAsHTMLWarning
from core.media_helpers import iter_epub_content_documents

warnings.filterwarnings("ignore", category=XMLParsedAsHTMLWarning)


class StyleScanner:
    """Scans DOCX/EPUB files for available split styles."""
    
    def __init__(self):
        pass
    
    def scan_styles(self, file_path: str) -> List[str]:
        """
        Scan DOCX/EPUB file and return list of unique styles.
        
        Args:
            file_path: Path to DOCX file
            
        Returns:
            List of style names sorted alphabetically
        """
        path = Path(file_path)
        
        if not path.exists():
            raise FileNotFoundError(f"File not found: {file_path}")

        ext = path.suffix.lower()
        if ext == '.docx':
            return self._scan_docx_styles(path)
        if ext == '.epub':
            return self._scan_epub_styles(path)

        raise ValueError("Style scanning is only available for DOCX and EPUB files")

    def _scan_docx_styles(self, path: Path) -> List[str]:
        doc = Document(path)
        styles = set()
        
        for para in doc.paragraphs:
            if para.style.name:
                styles.add(para.style.name)
        
        return sorted(list(styles))

    def _scan_epub_styles(self, path: Path) -> List[str]:
        book = epub.read_epub(path)
        styles = set()
        block_tags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote']

        for item in iter_epub_content_documents(book):
            soup = BeautifulSoup(item.get_content(), 'lxml')
            body = soup.find('body')
            if not body:
                continue

            for node in body.find_all(block_tags):
                if node.name in ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']:
                    styles.add(f"Heading {node.name[1]}")

                for cls in node.get('class', []):
                    cls_name = str(cls).strip()
                    if cls_name:
                        styles.add(f"Class: {cls_name}")

        return sorted(list(styles))
    
    def get_heading_styles(self, file_path: str) -> List[str]:
        """
        Get only heading styles from DOCX/EPUB file.
        
        Args:
            file_path: Path to DOCX file
            
        Returns:
            List of heading style names (e.g., "Heading 1", "Heading 2")
        """
        all_styles = self.scan_styles(file_path)
        heading_styles = [s for s in all_styles if s.lower().startswith('heading')]
        return sorted(heading_styles)


# Global instance
style_scanner = StyleScanner()
