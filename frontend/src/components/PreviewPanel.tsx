import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useAppStore } from '../store/appStore';

const PART_COLORS = [
  'var(--color-primary)',
  'var(--color-yellow)',
  'var(--color-green)',
  'var(--color-red)',
  'var(--part-5)',
  'var(--part-6)',
];

const PART_LABEL_COLORS = [
  '#00F7FF', '#FFEF33', '#28E272', '#FF3C3C', '#B464FF', '#FF8C00',
];

function getPagePartIdx(page: number, splitPoints: number[]): number {
  const sorted = [1, ...splitPoints].sort((a, b) => a - b);
  let idx = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] <= page) idx = i;
    else break;
  }
  return idx;
}

export default function PreviewPanel() {
  const docInfo = useAppStore((s) => s.document);
  const splitResult = useAppStore((s) => s.splitResult);
  const pdfSplitPoints = useAppStore((s) => s.pdfSplitPoints);
  const pdfSplitLabels = useAppStore((s) => s.pdfSplitLabels);
  const togglePdfSplitPoint = useAppStore((s) => s.togglePdfSplitPoint);
  const [selectedPart, setSelectedPart] = useState<number | null>(null);
  const [zoom, setZoom] = useState(100);
  const previewRef = useRef<HTMLDivElement>(null);

  const clampZoom = (v: number) => Math.min(200, Math.max(25, Math.round(v)));

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z - Math.sign(e.deltaY) * 10));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const highlightedHtml = useMemo(() => {
    if (!docInfo || !splitResult || docInfo.type === 'pdf') return null;
    const parts = splitResult.parts;
    let result = '';
    parts.forEach((part, idx) => {
      const colorClass = `part-${((idx % 6) + 1)}`;
      result += `<div class="part-highlight ${colorClass}" data-part="${part.index}">`;
      result += `<span class="part-label" style="background: ${PART_COLORS[idx % 6]}">PART ${part.index}</span>`;
      result += part.html;
      result += '</div>';
    });
    return result;
  }, [docInfo, splitResult]);

  const handlePageClick = useCallback((pageNum: number) => {
    if (pageNum === 1) return;
    togglePdfSplitPoint(pageNum);
  }, [togglePdfSplitPoint]);

  if (!docInfo) {
    return (
      <div className="app-content-main" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="empty-state">
          <div className="empty-state-title">NO DOCUMENT LOADED</div>
          <div className="empty-state-description">DROP A FILE OR CLICK BROWSE TO GET STARTED</div>
        </div>
      </div>
    );
  }

  // ── PDF Preview Mode ───────────────────────────────────────────────────────
  if (docInfo.type === 'pdf' && docInfo.pages) {
    const pages = docInfo.pages;
    const totalParts = pdfSplitPoints.length + 1;

    // Build part legend items from current split points
    const partLegendItems = Array.from({ length: totalParts }, (_, i) => i + 1);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
        {/* Part Legend */}
        <div className="part-legend" style={{ flexShrink: 0, borderRadius: 0, margin: '16px 16px 0 16px' }}>
          <button
            className="part-legend-item"
            onClick={() => setSelectedPart(null)}
            style={{
              background: selectedPart === null ? 'var(--color-primary)' : 'var(--color-surface-2)',
              fontWeight: selectedPart === null ? 900 : 700,
            }}
          >
            ALL
          </button>
          {partLegendItems.map((partNum, idx) => (
            <button
              key={partNum}
              className="part-legend-item"
              onClick={() => setSelectedPart(selectedPart === partNum ? null : partNum)}
              style={{
                background: selectedPart === partNum ? PART_LABEL_COLORS[idx % 6] : 'var(--color-surface-2)',
                fontWeight: selectedPart === partNum ? 900 : 700,
              }}
            >
              <div className="part-legend-color" style={{ background: PART_LABEL_COLORS[idx % 6] }} />
              PART {partNum}
            </button>
          ))}
        </div>

        {/* Doc info + Zoom controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', flexShrink: 0, flexWrap: 'wrap' }}>
          <span className="neo-badge primary" style={{ color: '#111111' }}>
            {(docInfo.pageCount || pages.length)} PAGES
          </span>
          <span className="neo-badge success" style={{ color: '#111111' }}>
            {totalParts} PART{totalParts !== 1 ? 'S' : ''}
          </span>
          <span className="neo-badge muted">{docInfo.fileName}</span>
          <span className="neo-badge muted">{docInfo.fileSize}</span>

          {/* Zoom */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: 'auto' }}>
            <button
              className="neo-button small"
              onClick={() => setZoom((z) => clampZoom(z - 10))}
              title="Zoom out (Ctrl+Scroll)"
              style={{ padding: '4px 8px', fontSize: '14px', lineHeight: 1 }}
            >−</button>
            <span
              style={{ fontSize: '11px', fontWeight: 700, minWidth: '40px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
              onClick={() => setZoom(100)}
              title="Reset zoom"
            >{zoom}%</span>
            <button
              className="neo-button small"
              onClick={() => setZoom((z) => clampZoom(z + 10))}
              title="Zoom in (Ctrl+Scroll)"
              style={{ padding: '4px 8px', fontSize: '14px', lineHeight: 1 }}
            >+</button>
          </div>
        </div>

        {/* Pages */}
        <div className="preview-container" style={{ flex: 1 }} ref={previewRef}>
          <div className="pdf-pages-container" style={{ width: `${zoom}%`, margin: '0 auto' }}>
            {pages.map((pageImg, idx) => {
              const pageNum = idx + 1;
              const partIdx = getPagePartIdx(pageNum, pdfSplitPoints);
              const isSplitPoint = pdfSplitPoints.includes(pageNum);
              const isPageOne = pageNum === 1;

              if (selectedPart !== null && partIdx + 1 !== selectedPart) return null;

              return (
                <div
                  key={pageNum}
                  className={`pdf-page-wrapper${isPageOne ? ' page-one' : ''}${isSplitPoint ? ' is-split-point' : ''}`}
                  onClick={() => handlePageClick(pageNum)}
                >
                  <img src={pageImg} alt={`Page ${pageNum}`} className="pdf-page-img" />

                  {/* Color overlay */}
                  <div className={`pdf-page-overlay part-${(partIdx % 6) + 1}`} />

                  {/* Part label */}
                  <span
                    className="pdf-page-part-label"
                    style={{ background: PART_LABEL_COLORS[partIdx % 6], maxWidth: '75%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    title={pdfSplitLabels[pageNum]}
                  >
                    PART {partIdx + 1}
                    {isSplitPoint && pdfSplitLabels[pageNum] ? ` · ${pdfSplitLabels[pageNum]}` : ''}
                  </span>

                  {/* Page number */}
                  <span className="pdf-page-number">P.{pageNum}</span>

                  {/* Hover hint */}
                  {!isPageOne && (
                    <div className="pdf-page-hover-hint">
                      <span className="pdf-page-hover-hint-text">
                        {isSplitPoint ? '✕ REMOVE SPLIT' : '+ SPLIT HERE'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ── Standard (DOCX / EPUB / TXT) Preview Mode ─────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Part Legend */}
      {splitResult && (
        <div className="part-legend" style={{ flexShrink: 0, borderRadius: 0, margin: '16px 16px 0 16px' }}>
          <button
            className="part-legend-item"
            onClick={() => setSelectedPart(null)}
            style={{
              background: selectedPart === null ? 'var(--color-primary)' : 'var(--color-surface-2)',
              fontWeight: selectedPart === null ? 900 : 700,
            }}
          >
            ALL
          </button>
          {splitResult.parts.map((part, idx) => (
            <button
              key={part.index}
              className="part-legend-item"
              onClick={() => setSelectedPart(selectedPart === part.index ? null : part.index)}
              style={{
                background: selectedPart === part.index ? PART_COLORS[idx % 6] : 'var(--color-surface-2)',
                fontWeight: selectedPart === part.index ? 900 : 700,
              }}
            >
              <div className="part-legend-color" style={{ background: PART_COLORS[idx % 6] }} />
              PART {part.index}
            </button>
          ))}
        </div>
      )}

      {/* Document Info */}
      <div style={{ display: 'flex', gap: '12px', padding: '12px 16px', flexShrink: 0, flexWrap: 'wrap' }}>
        <span className="neo-badge primary" style={{ color: '#111111' }}>
          {docInfo.charCount.toLocaleString()} CHARS
        </span>
        <span className="neo-badge success" style={{ color: '#111111' }}>
          {docInfo.wordCount.toLocaleString()} WORDS
        </span>
        <span className="neo-badge muted">{docInfo.fileName}</span>
        <span className="neo-badge muted">{docInfo.fileSize}</span>
      </div>

      {/* Preview Content */}
      <div className="preview-container" style={{ flex: 1 }}>
        {splitResult && highlightedHtml ? (
          <div className="preview-content">
            {selectedPart !== null ? (
              (() => {
                const part = splitResult.parts.find((p) => p.index === selectedPart);
                if (!part) return null;
                const idx = splitResult.parts.indexOf(part);
                const colorClass = `part-${((idx % 6) + 1)}`;
                return (
                  <div
                    className={`part-highlight ${colorClass}`}
                    data-part={part.index}
                    dangerouslySetInnerHTML={{
                      __html: `<span class="part-label" style="background: ${PART_COLORS[idx % 6]}">PART ${part.index}</span>${part.html}`,
                    }}
                  />
                );
              })()
            ) : (
              <div dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
            )}
          </div>
        ) : (
          <div
            className="preview-content"
            dangerouslySetInnerHTML={{ __html: docInfo.html }}
          />
        )}
      </div>
    </div>
  );
}
