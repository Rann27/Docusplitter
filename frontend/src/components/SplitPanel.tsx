import React, { useCallback, useEffect } from 'react';
import { useAppStore } from '../store/appStore';
import { usePyWebView } from '../hooks/usePyWebView';

export default function SplitPanel() {
  const {
    filePath,
    document: docInfo,
    splitMethod,
    nParts,
    marker,
    selectedStyle,
    scannedStyles,
    pdfSplitPoints,
    setSplitMethod,
    setNParts,
    setMarker,
    setSelectedStyle,
    setSplitResult,
    togglePdfSplitPoint,
    setStatus,
    addToast,
    status,
  } = useAppStore();

  const { splitByN, splitByMarkers, splitByStyle, updateConfig } = usePyWebView();
  const isLoading = status === 'loading' || status === 'splitting' || status === 'saving';
  const isPdf = docInfo?.type === 'pdf';

  // Auto-compute PDF split result from split points
  useEffect(() => {
    if (!isPdf || !docInfo?.pageCount) return;
    const totalPages = docInfo.pageCount;
    const normalized = [...pdfSplitPoints].sort((a, b) => a - b);
    const allStarts = [1, ...normalized];
    const parts = allStarts.map((start, i) => {
      const end = i + 1 < allStarts.length ? allStarts[i + 1] - 1 : totalPages;
      return {
        index: i + 1,
        startPage: start,
        endPage: end,
        startChar: 0,
        endChar: 0,
        html: '',
        headingText: end > start ? `Pages ${start}-${end}` : `Page ${start}`,
      };
    });
    setSplitResult({ parts, totalParts: parts.length });
  }, [isPdf, pdfSplitPoints, docInfo?.pageCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSplit = useCallback(async () => {
    if (!filePath) {
      addToast('error', 'NO DOCUMENT LOADED');
      return;
    }

    try {
      setStatus('splitting', 'SPLITTING...');
      let result: any;

      if (splitMethod === 'n_parts') {
        if (nParts < 2) {
          addToast('error', 'MINIMUM 2 PARTS REQUIRED');
          setStatus('error', 'INVALID PARAMETERS');
          return;
        }
        result = await splitByN(filePath, nParts);
        updateConfig({ lastSplitMethod: 'n_parts', lastNParts: nParts });
      } else if (splitMethod === 'markers') {
        if (!marker.trim()) {
          addToast('error', 'MARKER STRING REQUIRED');
          setStatus('error', 'INVALID PARAMETERS');
          return;
        }
        result = await splitByMarkers(filePath, marker);
        updateConfig({ lastSplitMethod: 'markers', lastMarker: marker });
      } else if (splitMethod === 'style') {
        if (!selectedStyle) {
          addToast('error', 'SELECT A STYLE');
          setStatus('error', 'INVALID PARAMETERS');
          return;
        }
        result = await splitByStyle(filePath, selectedStyle);
        updateConfig({ lastSplitMethod: 'style', lastStyle: selectedStyle });
      }

      setSplitResult(result);
      setStatus('done', `SPLIT INTO ${result.totalParts} PARTS`);
      addToast('success', `SPLIT INTO ${result.totalParts} PARTS`);
    } catch (err: any) {
      setStatus('error', 'SPLIT FAILED');
      addToast('error', 'SPLIT FAILED');
    }
  }, [filePath, splitMethod, nParts, marker, selectedStyle, splitByN, splitByMarkers, splitByStyle, setSplitResult, setStatus, addToast, updateConfig]);

  // ── PDF Split UI ───────────────────────────────────────────────────────────
  if (isPdf) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="neo-h2" style={{ textTransform: 'uppercase' }}>SPLIT METHOD</div>

        <div style={{
          padding: '12px',
          background: 'var(--color-surface-2)',
          border: '2.5px solid var(--color-border)',
          fontSize: '11px',
          textTransform: 'uppercase',
          fontWeight: 700,
          color: 'var(--color-text-muted)',
          lineHeight: 1.6,
        }}>
          CLICK PAGES IN THE PREVIEW TO MARK SPLIT POINTS.
          EACH MARKED PAGE STARTS A NEW PART.
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="neo-caption">
            SPLIT POINTS ({pdfSplitPoints.length})
          </label>
          {pdfSplitPoints.length === 0 ? (
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', padding: '8px 0' }}>
              NO SPLIT POINTS — FULL DOCUMENT IS ONE PART
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {pdfSplitPoints.map((page) => (
                <div
                  key={page}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    background: 'var(--color-surface-2)',
                    border: '2.5px solid var(--color-border)',
                    fontSize: '12px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  <span>PAGE {page}</span>
                  <button
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--color-red)',
                      fontWeight: 900,
                      fontSize: '14px',
                      lineHeight: 1,
                      padding: '0 4px',
                    }}
                    onClick={() => togglePdfSplitPoint(page)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="neo-h2" style={{ textTransform: 'uppercase' }}>SPLIT METHOD</div>

      <div className="neo-radio-group">
        <div
          className={`neo-radio-option${splitMethod === 'n_parts' ? ' active' : ''}`}
          onClick={() => setSplitMethod('n_parts')}
        >
          <div className="neo-radio-indicator" />
          <div>
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>N EQUAL PARTS</div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>SPLIT INTO EQUAL SECTIONS</div>
          </div>
        </div>

        <div
          className={`neo-radio-option${splitMethod === 'markers' ? ' active' : ''}`}
          onClick={() => setSplitMethod('markers')}
        >
          <div className="neo-radio-indicator" />
          <div>
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY MARKER</div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>SPLIT AT MARKER STRING</div>
          </div>
        </div>

        <div
          className={`neo-radio-option${splitMethod === 'style' ? ' active' : ''}`}
          onClick={() => setSplitMethod('style')}
        >
          <div className="neo-radio-indicator" />
          <div>
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY STYLE</div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>SPLIT AT STYLE (DOCX/EPUB)</div>
          </div>
        </div>
      </div>

      {/* Parameters */}
      {splitMethod === 'n_parts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label className="neo-caption" style={{ textTransform: 'uppercase' }}>NUMBER OF PARTS</label>
          <input
            type="number"
            className="neo-input"
            min={2}
            max={999}
            value={nParts}
            onChange={(e) => {
              const parsed = parseInt(e.target.value, 10);
              const next = Number.isFinite(parsed)
                ? Math.min(999, Math.max(2, parsed))
                : 2;
              setNParts(next);
            }}
            disabled={isLoading}
          />
        </div>
      )}

      {splitMethod === 'markers' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label className="neo-caption" style={{ textTransform: 'uppercase' }}>MARKER STRING</label>
          <textarea
            className="neo-textarea"
            placeholder="ENTER MARKER TEXT..."
            value={marker}
            onChange={(e) => setMarker(e.target.value)}
            disabled={isLoading}
            rows={3}
          />
        </div>
      )}

      {splitMethod === 'style' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label className="neo-caption" style={{ textTransform: 'uppercase' }}>SELECT STYLE</label>
          {scannedStyles.length > 0 ? (
            <select
              className="neo-select"
              value={selectedStyle}
              onChange={(e) => setSelectedStyle(e.target.value)}
              disabled={isLoading}
            >
              <option value="">CHOOSE A STYLE...</option>
              {scannedStyles.map((style) => (
                <option key={style} value={style}>{style}</option>
              ))}
            </select>
          ) : (
            <div style={{ padding: '12px', color: 'var(--color-text-muted)', fontSize: '12px', textTransform: 'uppercase' }}>
              NO STYLES FOUND FOR THIS FILE
            </div>
          )}
        </div>
      )}

      <button
        className="neo-button full-width"
        onClick={handleSplit}
        disabled={isLoading || !filePath}
      >
        SPLIT DOCUMENT
      </button>
    </div>
  );
}