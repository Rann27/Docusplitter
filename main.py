import os
import sys
import threading
import http.server
import functools
import socket
import json
import webview
from webview.dom import DOMEventHandler
from api import API


def find_free_port():
    """Find a free port on localhost."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def start_http_server(directory, port):
    """Start a simple HTTP server to serve frontend static files."""
    handler = functools.partial(
        http.server.SimpleHTTPRequestHandler,
        directory=directory
    )
    server = http.server.HTTPServer(('127.0.0.1', port), handler)
    server.serve_forever()


def setup_drop_bridge(window):
    """Bridge native file drops from PyWebView to frontend __handleDrop callback."""

    def on_drop(event):
        data_transfer = event.get('dataTransfer', {}) if isinstance(event, dict) else {}
        files = data_transfer.get('files', []) if isinstance(data_transfer, dict) else []

        file_path = None
        for file_info in files:
            if not isinstance(file_info, dict):
                continue

            full_path = file_info.get('pywebviewFullPath') or file_info.get('path')
            if full_path:
                file_path = full_path
                break

        if not file_path:
            return

        # Use JSON encoding so Windows paths are escaped correctly in JS.
        payload = json.dumps(file_path)
        if os.path.isdir(file_path):
            window.evaluate_js(f"if (window.__handleFolderDrop) window.__handleFolderDrop({payload});")
        else:
            window.evaluate_js(f"if (window.__handleDrop) window.__handleDrop({payload});")

    def on_loaded():
        # Register document-level listeners so drop works reliably in WebView2.
        window.dom.document.on('dragover', DOMEventHandler(lambda _event: None, prevent_default=True))
        window.dom.document.on('drop', DOMEventHandler(on_drop, prevent_default=True))

    window.events.loaded += on_loaded


def main():
    api = API()
    
    # Determine frontend directory
    base_dir = os.path.dirname(os.path.abspath(__file__))
    frontend_dir = os.path.join(base_dir, 'frontend', 'out')
    
    if not os.path.exists(frontend_dir):
        print(f"ERROR: Frontend output directory not found: {frontend_dir}")
        print("Please run 'cd frontend && npm run build' first.")
        sys.exit(1)
    
    # Start HTTP server for frontend static files
    port = find_free_port()
    server_thread = threading.Thread(
        target=start_http_server,
        args=(frontend_dir, port),
        daemon=True
    )
    server_thread.start()
    
    url = f'http://127.0.0.1:{port}'
    print(f"Serving frontend from: {frontend_dir}")
    print(f"URL: {url}")
    
    # Create PyWebView window
    window = webview.create_window(
        'DOCUSPLITTER',
        url,
        js_api=api,
        width=1200,
        height=800,
        min_size=(900, 600),
    )

    setup_drop_bridge(window)
    
    # Start webview (blocks until window closes)
    dev_mode = os.environ.get('DEV_MODE', '0') == '1'
    webview.start(debug=dev_mode)


if __name__ == '__main__':
    main()