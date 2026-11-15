import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FolderOpen } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { usePyWebView } from '../hooks/usePyWebView';
import { buildAutoOutputPath } from '../utils/outputPath';

export default function ExportPanel() {
  const {
    filePath,
    document,
    splitResult,
    splitMethod,
    nParts,
    marker,
    selectedStyle,
    pdfSplitPoints,
    pdfSplitLabels,
    epubSplitPoints,
    epubTocSplitPoints,
    mdSplitPoints,
    outputFormat,
    outputPath,
    outputPathIsAuto,
    epubTxtAddBlankLine,
    renameByHeading,
    addPrefixNumber,
    setOutputFormat,
    setOutputPath,
    setOutputPathAuto,
    setEpubTxtAddBlankLine,
    setRenameByHeading,
    setAddPrefixNumber,
    setStatus,
    addToast,
    status,
  } = useAppStore();

  const { saveSplit, openFolderDialog, updateConfig } = usePyWebView();
  const isLoading = status === 'loading' || status === 'splitting' || status === 'saving';
  const isEpubToTxt = document?.type === 'epub' && outputFormat === 'txt';
  const hasPdfHeadingLabels = splitMethod === 'pages' && document?.type === 'pdf' && Object.keys(pdfSplitLabels).length > 0;
  const showRenameByHeading = hasPdfHeadingLabels || ((splitMethod === 'style' || splitMethod === 'paragraphs' || splitMethod === 'lines' || splitMethod === 'toc') && (document?.type === 'docx' || document?.type === 'epub' || document?.type === 'md'));
  const [folderDragOver, setFolderDragOver] = useState(false);

  // Update auto path when output format changes
  useEffect(() => {
    if (outputPathIsAuto && filePath && document) {
      setOutputPathAuto(buildAutoOutputPath(filePath, outputFormat, document.type));
    }
  }, [outputFormat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Register native folder drop handler
  useEffect(() => {
    (window as any).__handleFolderDrop = (folderPath: string) => {
      if (folderPath) {
        setOutputPath(folderPath);
        updateConfig({ lastOutputPath: folderPath });
        addToast('info', 'OUTPUT FOLDER UPDATED');
      }
    };
    return () => { delete (window as any).__handleFolderDrop; };
  }, [setOutputPath, updateConfig, addToast]);

  const handleBrowseOutput = useCallback(async () => {
    const folder = await openFolderDialog();
    if (folder) {
      setOutputPath(folder);
      updateConfig({ lastOutputPath: folder });
    }
  }, [openFolderDialog, setOutputPath, updateConfig]);

  const handleExport = useCallback(async () => {
    if (!filePath || !splitResult) {
      addToast('error', 'NO SPLIT RESULT TO EXPORT');
      return;
    }

    if (!outputPath) {
      addToast('error', 'SELECT OUTPUT FOLDER');
      return;
    }

    try {
      setStatus('saving', 'SAVING FILES...');

      const params: Record<string, any> = {};
      if (splitMethod === 'n_parts') params.n = nParts;
      else if (splitMethod === 'markers') params.marker = marker;
      else if (splitMethod === 'style') params.style = selectedStyle;
      else if (splitMethod === 'pages') {
        params.splitPoints = pdfSplitPoints;
        // Part names (from headings or search hits) are decided in the frontend.
        params.splitLabels = Object.fromEntries(
          splitResult.parts.map((part) => [part.startPage, part.headingText || '']),
        );
      }
      else if (splitMethod === 'paragraphs') params.splitPoints = epubSplitPoints;
      else if (splitMethod === 'lines') params.splitPoints = mdSplitPoints;
      else if (splitMethod === 'toc') params.selectedTocIndices = epubTocSplitPoints;
      params.epubTxtAddBlankLine = epubTxtAddBlankLine;
      params.renameByHeading = renameByHeading;
      params.addPrefixNumber = renameByHeading && addPrefixNumber;

      const result = await saveSplit(filePath, splitMethod, params, outputFormat, outputPath);

      if (result.success) {
        setStatus('done', 'EXPORT COMPLETE');
        addToast('success', `EXPORTED ${result.files.length} FILES`);
      } else {
        setStatus('error', 'EXPORT FAILED');
        addToast('error', result.error || 'EXPORT FAILED');
      }
    } catch (err: any) {
      setStatus('error', 'EXPORT FAILED');
      addToast('error', 'EXPORT FAILED');
    }
  }, [filePath, splitResult, splitMethod, nParts, marker, selectedStyle, pdfSplitPoints, epubSplitPoints, epubTocSplitPoints, mdSplitPoints, outputFormat, outputPath, saveSplit, setStatus, addToast, epubTxtAddBlankLine, renameByHeading, addPrefixNumber]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div className="neo-h2" style={{ textTransform: 'uppercase' }}>EXPORT</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <label className="neo-caption">OUTPUT FORMAT</label>
        <select
          className="neo-select"
          value={outputFormat}
          onChange={(e) => setOutputFormat(e.target.value)}
          disabled={isLoading}
        >
          <option value="same">SAME AS ORIGINAL</option>
          <option value="docx">DOCX</option>
          <option value="epub">EPUB</option>
          <option value="txt">TXT</option>
          <option value="md">MARKDOWN (.MD)</option>
          <option value="pdf">PDF</option>
        </select>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <label className="neo-caption">OUTPUT FOLDER</label>
        <div
          style={{ display: 'flex', gap: '8px' }}
          onDragOver={(e) => { e.preventDefault(); setFolderDragOver(true); }}
          onDragLeave={() => setFolderDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setFolderDragOver(false);
            const file = e.dataTransfer.files[0] as any;
            if (file?.path) {
              setOutputPath(file.path);
              updateConfig({ lastOutputPath: file.path });
              addToast('info', 'OUTPUT FOLDER UPDATED');
            }
          }}
        >
          <input
            type="text"
            className="neo-input"
            value={outputPath}
            onChange={(e) => setOutputPath(e.target.value)}
            onBlur={(e) => {
              const path = e.target.value.trim();
              if (path) updateConfig({ lastOutputPath: path });
            }}
            placeholder="DROP FOLDER OR CLICK BROWSE..."
            disabled={isLoading}
            style={{
              flex: 1,
              outline: folderDragOver ? '2px solid var(--color-primary)' : undefined,
            }}
          />
          <button
            className="neo-button small"
            onClick={handleBrowseOutput}
            disabled={isLoading}
          >
            <FolderOpen size={14} />
          </button>
        </div>
      </div>

      {isEpubToTxt && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label className="neo-caption">EPUB TO TXT PARAGRAPH GAP</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px', textTransform: 'uppercase', fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={epubTxtAddBlankLine}
              onChange={(e) => setEpubTxtAddBlankLine(e.target.checked)}
              disabled={isLoading}
              style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
            />
            ADD BLANK LINE BETWEEN PARAGRAPHS
          </label>
        </div>
      )}

      {showRenameByHeading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label className="neo-caption">FILE NAMING</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px', textTransform: 'uppercase', fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={renameByHeading}
              onChange={(e) => setRenameByHeading(e.target.checked)}
              disabled={isLoading}
              style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
            />
            RENAME BY HEADING
          </label>

          {renameByHeading && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px', textTransform: 'uppercase', fontWeight: 700, paddingLeft: '4px' }}>
              <input
                type="checkbox"
                checked={addPrefixNumber}
                onChange={(e) => setAddPrefixNumber(e.target.checked)}
                disabled={isLoading}
                style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
              />
              ADD PREFIX NUMBER
            </label>
          )}
          {renameByHeading && (
            <div style={{ fontSize: '10px', color: 'var(--color-text-subtle)', textTransform: 'uppercase', paddingLeft: '4px', lineHeight: 1.5 }}>
              MENAMBAHKAN NOMOR URUT DI DEPAN NAMA FILE (01_, 02_, DST)
              AGAR URUTAN FILE SESUAI DOKUMEN ASLI, BUKAN URUTAN ABJAD.
            </div>
          )}
        </div>
      )}

      <button
        className="neo-button full-width success"
        onClick={handleExport}
        disabled={isLoading || !splitResult || !outputPath}
      >
        <Download size={16} />
        EXPORT FILES
      </button>
    </div>
  );
}