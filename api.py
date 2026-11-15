import webview
from pathlib import Path
from typing import Optional, Dict, Any
from core.storage import storage
from core.loader import loader
from core.style_scanner import style_scanner
from core.splitter import splitter
from core.exporter import exporter


class API:
    """PyWebView API bindings for DocuSplitter."""
    
    def __init__(self):
        self.current_file = None
        self.current_document = None
    
    # ==================== File Operations ====================
    
    def open_file_dialog(self) -> Optional[str]:
        """Open file picker dialog and return selected file path."""
        result = webview.windows[0].create_file_dialog(
            webview.FileDialog.OPEN,
            file_types=('Documents (*.epub;*.docx;*.txt;*.pdf;*.md)', 'All files (*.*)')
        )
        if result and len(result) > 0:
            return result[0]
        return None
    
    def open_folder_dialog(self) -> Optional[str]:
        """Open folder picker dialog and return selected folder path."""
        result = webview.windows[0].create_file_dialog(webview.FileDialog.FOLDER)
        if result and len(result) > 0:
            return result[0]
        return None
    
    def load_document(self, file_path: str) -> Dict[str, Any]:
        """Load document and return rendered HTML with metadata."""
        try:
            self.current_file = file_path
            self.current_document = loader.load_document(file_path)
            return self.current_document
        except Exception as e:
            raise Exception(f"Failed to load document: {str(e)}")
    
    def drop_file(self, file_path: str) -> Dict[str, Any]:
        """Handle drag & drop file and load it."""
        return self.load_document(file_path)
    
    # ==================== Split Operations ====================
    
    def split_by_n(self, file_path: str, n: int) -> Dict[str, Any]:
        """Split document into n equal parts."""
        try:
            result = splitter.split_by_n(file_path, n)
            return self._strip_content(result)
        except Exception as e:
            raise Exception(f"Failed to split document: {str(e)}")
    
    def split_by_markers(self, file_path: str, marker: str) -> Dict[str, Any]:
        """Split document by marker string."""
        try:
            result = splitter.split_by_markers(file_path, marker)
            return self._strip_content(result)
        except Exception as e:
            raise Exception(f"Failed to split document: {str(e)}")
    
    def split_by_style(self, file_path: str, style_name: str) -> Dict[str, Any]:
        """Split DOCX document by paragraph style."""
        try:
            result = splitter.split_by_style(file_path, style_name)
            return self._strip_content(result)
        except Exception as e:
            raise Exception(f"Failed to split document: {str(e)}")

    def split_by_paragraphs(self, file_path: str, split_indices: list) -> Dict[str, Any]:
        """Split EPUB document by paragraph/block index (text-search based)."""
        try:
            result = splitter.split_by_paragraphs(file_path, split_indices)
            return self._strip_content(result)
        except Exception as e:
            raise Exception(f"Failed to split document: {str(e)}")

    def split_by_lines(self, file_path: str, split_indices: list) -> Dict[str, Any]:
        """Split Markdown document by raw line index (text-search based)."""
        try:
            result = splitter.split_by_lines(file_path, split_indices)
            return self._strip_content(result)
        except Exception as e:
            raise Exception(f"Failed to split document: {str(e)}")

    def split_by_toc(self, file_path: str, selected_toc_indices: list = None) -> Dict[str, Any]:
        """Split EPUB document by Table of Contents (ToC) chapter entries."""
        try:
            result = splitter.split_by_toc(file_path, selected_toc_indices)
            return self._strip_content(result)
        except Exception as e:
            raise Exception(f"Failed to split document: {str(e)}")

    def _strip_content(self, result: Dict) -> Dict:
        """Remove non-serializable 'content' field from parts before sending to JS."""
        serializable_parts = []
        for part in result['parts']:
            entry = {
                'index': part['index'],
                'startChar': part['startChar'],
                'endChar': part['endChar'],
                'html': part['html'],
            }
            if 'headingText' in part:
                entry['headingText'] = part['headingText']
            if 'startPage' in part:
                entry['startPage'] = part['startPage']
            if 'endPage' in part:
                entry['endPage'] = part['endPage']
            serializable_parts.append(entry)
        return {
            'parts': serializable_parts,
            'totalParts': result['totalParts'],
        }
    
    # ==================== Style Scanning ====================
    
    def scan_styles(self, file_path: str) -> list:
        """Scan DOCX file for available paragraph styles."""
        try:
            return style_scanner.scan_styles(file_path)
        except Exception as e:
            raise Exception(f"Failed to scan styles: {str(e)}")
    
    # ==================== Export Operations ====================
    
    def save_split(
        self,
        file_path: str,
        method: str,
        params: Dict[str, Any],
        output_format: str,
        output_path: str
    ) -> Dict[str, Any]:
        """Save split document parts to files."""
        try:
            return exporter.save_split(file_path, method, params, output_format, output_path)
        except Exception as e:
            raise Exception(f"Failed to save split: {str(e)}")
    
    # ==================== Config Operations ====================
    
    def get_config(self) -> Dict[str, Any]:
        """Get application configuration."""
        return storage.get_config()
    
    def save_config(self, config: Dict[str, Any]) -> bool:
        """Save application configuration."""
        return storage.save_config(config)
    
    def update_config(self, updates: Dict[str, Any]) -> bool:
        """Update specific configuration keys."""
        return storage.update_config(updates)