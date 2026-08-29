import React, { useCallback, useState, useEffect } from 'react';
import { FileUp } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { usePyWebView } from '../hooks/usePyWebView';
import { buildAutoOutputPath } from '../utils/outputPath';

export default function DropZone() {
  const { setFilePath, setDocument, setStatus, addToast, setScannedStyles, outputFormat, setOutputPathAuto, setSplitMethod } = useAppStore();
  const { openFileDialog, loadDocument, dropFile, scanStyles } = usePyWebView();
  const [dragOver, setDragOver] = useState(false);

  const handleLoad = useCallback(async (filePath: string) => {
    if (!filePath) return;
    try {
      setStatus('loading', 'LOADING DOCUMENT...');
      setFilePath(filePath);
      const result = await loadDocument(filePath);
      setDocument(result);

      if (Array.isArray(result.styles) && result.styles.length > 0) {
        setScannedStyles(result.styles);
      } else if (filePath.toLowerCase().endsWith('.docx') || filePath.toLowerCase().endsWith('.epub')) {
        try {
          const styles = await scanStyles(filePath);
          setScannedStyles(styles);
        } catch {
          setScannedStyles([]);
        }
      } else {
        setScannedStyles([]);
      }
      
      setOutputPathAuto(buildAutoOutputPath(filePath, outputFormat, result.type));
      if (result.type === 'pdf') {
        setSplitMethod('pages');
      } else if (result.type === 'epub' && result.toc && result.toc.length > 0) {
        setSplitMethod('toc');
      } else {
        // The previous document may have left a method this one can't use
        // (e.g. 'toc' when this EPUB has none, or 'pages' after a PDF).
        setSplitMethod('n_parts');
      }
      setStatus('done', 'DOCUMENT LOADED');
      addToast('success', `LOADED: ${result.fileName}`);
    } catch (err: any) {
      setStatus('error', 'FAILED TO LOAD');
      addToast('error', 'FAILED TO LOAD DOCUMENT');
    }
  }, [loadDocument, scanStyles, setFilePath, setDocument, setStatus, addToast, setScannedStyles, outputFormat, setOutputPathAuto, setSplitMethod]);

  // Register PyWebView drop handler
  useEffect(() => {
    (window as any).__handleDrop = (filePath: string) => {
      if (filePath) {
        handleLoad(filePath);
      }
    };
    return () => {
      delete (window as any).__handleDrop;
    };
  }, [handleLoad]);

  const handleClick = useCallback(async () => {
    const filePath = await openFileDialog();
    if (filePath) {
      await handleLoad(filePath);
    }
  }, [openFileDialog, handleLoad]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setDragOver(false);
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);

    const files = e.dataTransfer.files;
    if (files.length === 0) {
      return;
    }

    const file = files[0] as any;
    const filePath = file?.path;

    if (!filePath) {
      // In PyWebView/WebView2, full paths are provided by the native drop bridge,
      // not always by the browser drop event object.
      if ((window as any).pywebview?.api) {
        setStatus('loading', 'PROCESSING DROP...');
        return;
      }

      addToast('error', 'DROP FAILED');
      setStatus('error', 'DROP FAILED');
      return;
    }

    try {
      setStatus('loading', 'LOADING DOCUMENT...');
      setFilePath(filePath);
      const result = await dropFile(filePath);
      setDocument(result);

      if (Array.isArray(result.styles) && result.styles.length > 0) {
        setScannedStyles(result.styles);
      } else if (filePath.toLowerCase().endsWith('.docx') || filePath.toLowerCase().endsWith('.epub')) {
        try {
          const styles = await scanStyles(filePath);
          setScannedStyles(styles);
        } catch {
          setScannedStyles([]);
        }
      } else {
        setScannedStyles([]);
      }

      setOutputPathAuto(buildAutoOutputPath(filePath, outputFormat, result.type));
      if (result.type === 'pdf') {
        setSplitMethod('pages');
      } else if (result.type === 'epub' && result.toc && result.toc.length > 0) {
        setSplitMethod('toc');
      } else {
        // The previous document may have left a method this one can't use
        // (e.g. 'toc' when this EPUB has none, or 'pages' after a PDF).
        setSplitMethod('n_parts');
      }
      setStatus('done', 'DOCUMENT LOADED');
      addToast('success', `LOADED: ${result.fileName}`);
    } catch {
      setStatus('error', 'FAILED TO LOAD');
      addToast('error', 'FAILED TO LOAD DOCUMENT');
    }
  }, [addToast, dropFile, scanStyles, setDocument, setFilePath, setScannedStyles, setStatus, outputFormat, setOutputPathAuto, setSplitMethod]);

  return (
    <div
      className={`neo-drop-zone${dragOver ? ' drag-over' : ''}`}
      onClick={handleClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="neo-drop-zone-icon">
        <FileUp size={40} />
      </div>
      <div className="neo-drop-zone-text">DROP DOCUMENT HERE</div>
      <div className="neo-drop-zone-hint">OR CLICK TO BROWSE</div>
      <div className="neo-drop-zone-hint" style={{ marginTop: '8px' }}>
        SUPPORTS EPUB, DOCX, TXT, PDF, MD
      </div>
    </div>
  );
}