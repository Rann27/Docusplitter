import React, { useCallback, useEffect, useMemo } from 'react';
import { useAppStore } from '../store/appStore';
import { usePyWebView } from '../hooks/usePyWebView';
import PdfSplitPanel from './PdfSplitPanel';

export default function SplitPanel() {
  const {
    filePath,
    document: docInfo,
    splitMethod,
    nParts,
    marker,
    selectedStyle,
    scannedStyles,
    epubSearchQuery,
    epubSplitPoints,
    epubTocSplitPoints,
    mdSearchQuery,
    mdSplitPoints,
    setSplitMethod,
    setNParts,
    setMarker,
    setSelectedStyle,
    setSplitResult,
    setEpubSearchQuery,
    toggleEpubSplitPoint,
    toggleEpubTocSplitPoint,
    selectAllEpubTocSplitPoints,
    clearAllEpubTocSplitPoints,
    setMdSearchQuery,
    toggleMdSplitPoint,
    setStatus,
    addToast,
    status,
  } = useAppStore();

  const { splitByN, splitByMarkers, splitByStyle, splitByParagraphs, splitByLines, splitByToc, updateConfig } = usePyWebView();
  const isLoading = status === 'loading' || status === 'splitting' || status === 'saving';
  const isPdf = docInfo?.type === 'pdf';
  const isEpub = docInfo?.type === 'epub';
  const isMd = docInfo?.type === 'md';

  // Live-update split preview for EPUB ToC split (backend call, debounced)
  useEffect(() => {
    if (!isEpub || splitMethod !== 'toc' || !filePath) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await splitByToc(filePath, epubTocSplitPoints);
        if (!cancelled) setSplitResult(result);
      } catch {
        // ignore live-preview errors
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [isEpub, splitMethod, filePath, epubTocSplitPoints]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live-update split preview for EPUB text-search split (backend call, debounced)
  useEffect(() => {
    if (!isEpub || splitMethod !== 'paragraphs' || !filePath) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await splitByParagraphs(filePath, epubSplitPoints);
        if (!cancelled) setSplitResult(result);
      } catch {
        // ignore live-preview errors — real errors surface on export
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [isEpub, splitMethod, filePath, epubSplitPoints]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live-update split preview for Markdown text-search split (backend call, debounced)
  useEffect(() => {
    if (!isMd || splitMethod !== 'lines' || !filePath) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await splitByLines(filePath, mdSplitPoints);
        if (!cancelled) setSplitResult(result);
      } catch {
        // ignore live-preview errors — real errors surface on export
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [isMd, splitMethod, filePath, mdSplitPoints]); // eslint-disable-line react-hooks/exhaustive-deps

  const truncate = (text: string, max = 90) => (text.length > max ? `${text.slice(0, max)}…` : text);

  const epubSearchMatches = useMemo(() => {
    if (!isEpub || !docInfo?.paragraphs || !epubSearchQuery.trim()) return [];
    const q = epubSearchQuery.trim().toLowerCase();
    return docInfo.paragraphs.filter((p) => p.index !== 1 && p.text.toLowerCase().includes(q));
  }, [isEpub, docInfo?.paragraphs, epubSearchQuery]);

  const mdSearchMatches = useMemo(() => {
    if (!isMd || !docInfo?.lines || !mdSearchQuery.trim()) return [];
    const q = mdSearchQuery.trim().toLowerCase();
    return docInfo.lines.filter((l) => l.index !== 1 && l.text.trim() && l.text.toLowerCase().includes(q));
  }, [isMd, docInfo?.lines, mdSearchQuery]);

  const handleSplit = useCallback(async () => {
    if (!filePath) {
      addToast('error', 'NO DOCUMENT LOADED');
      return;
    }

    try {
      setStatus('splitting', 'SPLITTING...');
      let result: any;

      if (splitMethod === 'toc') {
        result = await splitByToc(filePath, epubTocSplitPoints);
        updateConfig({ lastSplitMethod: 'toc' });
      } else if (splitMethod === 'n_parts') {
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
  }, [filePath, splitMethod, nParts, marker, selectedStyle, epubTocSplitPoints, epubSplitPoints, mdSplitPoints, splitByToc, splitByParagraphs, splitByLines, splitByN, splitByMarkers, splitByStyle, setSplitResult, setStatus, addToast, updateConfig]);
  // ── PDF Split UI ───────────────────────────────────────────────────────────
  if (isPdf) return <PdfSplitPanel />;

  // ── EPUB ToC Split UI ───────────────────────────────────────────────────────
  if (isEpub && splitMethod === 'toc') {
    const tocItems = docInfo?.toc || [];

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="neo-h2" style={{ textTransform: 'uppercase' }}>SPLIT METHOD</div>

        <div className="neo-radio-group">
          <div className="neo-radio-option active" onClick={() => setSplitMethod('toc')}>
            <div className="neo-radio-indicator" />
            <div>
              <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TABLE OF CONTENTS</div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>SPLIT OTOMATIS PER BAB (TOC)</div>
            </div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('n_parts')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>N EQUAL PARTS</div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('markers')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY MARKER</div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('style')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY STYLE</div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('paragraphs')}>
            <div className="neo-radio-indicator" />
            <div>
              <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TEXT SEARCH</div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>CARI KALIMAT, PILIH PARAGRAF</div>
            </div>
          </div>
        </div>

        {/* Info banner */}
        <div style={{
          padding: '10px 12px',
          background: 'var(--color-surface-2)',
          border: '2.5px solid var(--color-border)',
          fontSize: '11px',
          textTransform: 'uppercase',
          fontWeight: 700,
          color: 'var(--color-text-muted)',
          lineHeight: 1.6,
        }}>
          MEMECAH DOKUMEN BERDASARKAN DAFTAR ISI (TOC) BAWAAN EPUB.
          KLIK BAB UNTUK MENGAKTIFKAN/MENONAKTIFKAN SEBAGAI SPLIT POINT.
        </div>

        {/* ToC list controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label className="neo-caption">
            DAFTAR BAB / TOC ({epubTocSplitPoints.length}/{tocItems.length} DIPILIH)
          </label>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              className="neo-button small"
              style={{ padding: '2px 8px', fontSize: '10px' }}
              onClick={selectAllEpubTocSplitPoints}
            >
              ALL
            </button>
            <button
              className="neo-button small"
              style={{ padding: '2px 8px', fontSize: '10px' }}
              onClick={clearAllEpubTocSplitPoints}
            >
              CLEAR
            </button>
          </div>
        </div>

        {/* ToC items list */}
        {tocItems.length === 0 ? (
          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', padding: '8px 0' }}>
            TIDAK ADA DAFTAR ISI (TOC) TERDETEKSI DI FILE EPUB INI
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '280px', overflowY: 'auto' }}>
            {tocItems.map((item) => {
              const isActive = epubTocSplitPoints.includes(item.index);
              const indent = Math.max(0, (item.level - 1) * 12);
              return (
                <div
                  key={item.index}
                  onClick={() => toggleEpubTocSplitPoint(item.index)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    paddingLeft: `${10 + indent}px`,
                    background: isActive ? 'var(--color-primary)' : 'var(--color-surface-2)',
                    border: '2.5px solid var(--color-border)',
                    cursor: 'pointer',
                    fontSize: '11px',
                  }}
                >
                  <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: isActive ? '#111111' : 'var(--color-text-muted)' }}>
                    {isActive ? '✓' : '+'}
                  </span>
                  <span style={{
                    fontWeight: 900,
                    whiteSpace: 'nowrap',
                    fontSize: '10px',
                    padding: '2px 6px',
                    border: `1.5px solid ${isActive ? '#111111' : 'var(--color-border)'}`,
                    color: isActive ? '#111111' : 'var(--color-text-muted)',
                  }}>
                    {item.index}
                  </span>
                  <span style={{ color: isActive ? '#111111' : 'var(--color-text)', fontWeight: 700, lineHeight: 1.4, wordBreak: 'break-word' }}>
                    {item.title || `Chapter ${item.index}`}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {tocItems.length > 0 && epubTocSplitPoints.length === 0 && (
          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
            TIDAK ADA BAB DIPILIH — DOKUMEN JADI 1 PART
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

  // ── EPUB Text-Search Split UI ────────────────────────────────────────────────
  if (isEpub && splitMethod === 'paragraphs') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="neo-h2" style={{ textTransform: 'uppercase' }}>SPLIT METHOD</div>

        <div className="neo-radio-group">
          {docInfo?.toc && docInfo.toc.length > 0 && (
            <div className="neo-radio-option" onClick={() => setSplitMethod('toc')}>
              <div className="neo-radio-indicator" />
              <div>
                <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TABLE OF CONTENTS</div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>SPLIT OTOMATIS PER BAB (TOC)</div>
              </div>
            </div>
          )}
          <div className="neo-radio-option" onClick={() => setSplitMethod('n_parts')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>N EQUAL PARTS</div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('markers')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY MARKER</div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('style')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY STYLE</div>
          </div>
          <div className="neo-radio-option active" onClick={() => setSplitMethod('paragraphs')}>
            <div className="neo-radio-indicator" />
            <div>
              <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TEXT SEARCH</div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>CARI KALIMAT, PILIH PARAGRAF</div>
            </div>
          </div>
        </div>

        {/* Info banner */}
        <div style={{
          padding: '10px 12px',
          background: 'var(--color-surface-2)',
          border: '2.5px solid var(--color-border)',
          fontSize: '11px',
          textTransform: 'uppercase',
          fontWeight: 700,
          color: 'var(--color-text-muted)',
          lineHeight: 1.6,
        }}>
          KETIK KALIMAT UNTUK MENCARI PARAGRAF (SEPERTI CTRL+F).
          KLIK HASIL PENCARIAN UNTUK MENANDAI SEBAGAI SPLIT POINT.
        </div>

        {/* Search input */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="neo-caption">CARI KALIMAT</label>
          <input
            type="text"
            className="neo-input"
            placeholder="KETIK KATA ATAU KALIMAT..."
            value={epubSearchQuery}
            onChange={(e) => setEpubSearchQuery(e.target.value)}
          />
        </div>

        {/* Search results */}
        {epubSearchQuery.trim() && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label className="neo-caption">
              HASIL PENCARIAN ({epubSearchMatches.length})
            </label>
            {epubSearchMatches.length === 0 ? (
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', padding: '4px 0' }}>
                TIDAK ADA PARAGRAF YANG COCOK
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }}>
                {epubSearchMatches.map((match, i) => {
                  const isActive = epubSplitPoints.includes(match.index);
                  return (
                    <div
                      key={match.index}
                      onClick={() => toggleEpubSplitPoint(match.index)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        background: isActive ? 'var(--color-primary)' : 'var(--color-surface-2)',
                        border: '2.5px solid var(--color-border)',
                        cursor: 'pointer',
                        fontSize: '11px',
                      }}
                    >
                      <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: isActive ? '#111111' : 'var(--color-text-muted)' }}>
                        {isActive ? '✓' : '+'}
                      </span>
                      <span style={{
                        fontWeight: 900,
                        whiteSpace: 'nowrap',
                        fontSize: '10px',
                        padding: '2px 6px',
                        border: `1.5px solid ${isActive ? '#111111' : 'var(--color-border)'}`,
                        color: isActive ? '#111111' : 'var(--color-text-muted)',
                      }}>
                        {i + 1}/{epubSearchMatches.length}
                      </span>
                      <span style={{ color: isActive ? '#111111' : 'var(--color-text)', lineHeight: 1.4 }}>
                        {truncate(match.text)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Split points list */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="neo-caption">
            SPLIT POINTS ({epubSplitPoints.length})
          </label>
          {epubSplitPoints.length === 0 ? (
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', padding: '4px 0' }}>
              BELUM ADA — DOKUMEN JADI 1 PART
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {epubSplitPoints.map((idx) => {
                const para = docInfo?.paragraphs?.find((p) => p.index === idx);
                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '6px 10px',
                      background: 'var(--color-surface-2)',
                      border: '2.5px solid var(--color-border)',
                      fontSize: '11px',
                      fontWeight: 700,
                    }}
                  >
                    <span style={{ lineHeight: 1.4 }}>{truncate(para?.text || `PARAGRAF ${idx}`, 60)}</span>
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
                        flexShrink: 0,
                      }}
                      onClick={() => toggleEpubSplitPoint(idx)}
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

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

  // ── Markdown Text-Search Split UI ─────────────────────────────────────────────
  if (isMd && splitMethod === 'lines') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="neo-h2" style={{ textTransform: 'uppercase' }}>SPLIT METHOD</div>

        <div className="neo-radio-group">
          <div className="neo-radio-option" onClick={() => setSplitMethod('n_parts')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>N EQUAL PARTS</div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('markers')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY MARKER</div>
          </div>
          <div className="neo-radio-option" onClick={() => setSplitMethod('style')}>
            <div className="neo-radio-indicator" />
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY STYLE</div>
          </div>
          <div className="neo-radio-option active" onClick={() => setSplitMethod('lines')}>
            <div className="neo-radio-indicator" />
            <div>
              <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TEXT SEARCH</div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>CARI KALIMAT, PILIH BARIS</div>
            </div>
          </div>
        </div>

        {/* Info banner */}
        <div style={{
          padding: '10px 12px',
          background: 'var(--color-surface-2)',
          border: '2.5px solid var(--color-border)',
          fontSize: '11px',
          textTransform: 'uppercase',
          fontWeight: 700,
          color: 'var(--color-text-muted)',
          lineHeight: 1.6,
        }}>
          KETIK KALIMAT UNTUK MENCARI BARIS (SEPERTI CTRL+F).
          KLIK HASIL PENCARIAN UNTUK MENANDAI SEBAGAI SPLIT POINT.
          SPLIT TETAP PER BARIS ASLI FILE.
        </div>

        {/* Search input */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="neo-caption">CARI KALIMAT</label>
          <input
            type="text"
            className="neo-input"
            placeholder="KETIK KATA ATAU KALIMAT..."
            value={mdSearchQuery}
            onChange={(e) => setMdSearchQuery(e.target.value)}
          />
        </div>

        {/* Search results */}
        {mdSearchQuery.trim() && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label className="neo-caption">
              HASIL PENCARIAN ({mdSearchMatches.length})
            </label>
            {mdSearchMatches.length === 0 ? (
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', padding: '4px 0' }}>
                TIDAK ADA BARIS YANG COCOK
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }}>
                {mdSearchMatches.map((match, i) => {
                  const isActive = mdSplitPoints.includes(match.index);
                  return (
                    <div
                      key={match.index}
                      onClick={() => toggleMdSplitPoint(match.index)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        background: isActive ? 'var(--color-primary)' : 'var(--color-surface-2)',
                        border: '2.5px solid var(--color-border)',
                        cursor: 'pointer',
                        fontSize: '11px',
                      }}
                    >
                      <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: isActive ? '#111111' : 'var(--color-text-muted)' }}>
                        {isActive ? '✓' : '+'}
                      </span>
                      <span style={{
                        fontWeight: 900,
                        whiteSpace: 'nowrap',
                        fontSize: '10px',
                        padding: '2px 6px',
                        border: `1.5px solid ${isActive ? '#111111' : 'var(--color-border)'}`,
                        color: isActive ? '#111111' : 'var(--color-text-muted)',
                      }}>
                        {i + 1}/{mdSearchMatches.length}
                      </span>
                      <span style={{ color: isActive ? '#111111' : 'var(--color-text)', lineHeight: 1.4 }}>
                        {truncate(match.text)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Split points list */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="neo-caption">
            SPLIT POINTS ({mdSplitPoints.length})
          </label>
          {mdSplitPoints.length === 0 ? (
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', padding: '4px 0' }}>
              BELUM ADA — DOKUMEN JADI 1 PART
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {mdSplitPoints.map((idx) => {
                const line = docInfo?.lines?.find((l) => l.index === idx);
                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '6px 10px',
                      background: 'var(--color-surface-2)',
                      border: '2.5px solid var(--color-border)',
                      fontSize: '11px',
                      fontWeight: 700,
                    }}
                  >
                    <span style={{ lineHeight: 1.4 }}>LINE {idx}: {truncate(line?.text || '', 55)}</span>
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
                        flexShrink: 0,
                      }}
                      onClick={() => toggleMdSplitPoint(idx)}
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="neo-h2" style={{ textTransform: 'uppercase' }}>SPLIT METHOD</div>

      <div className="neo-radio-group">
        {isEpub && docInfo?.toc && docInfo.toc.length > 0 && (
          <div
            className={`neo-radio-option${splitMethod === 'toc' ? ' active' : ''}`}
            onClick={() => setSplitMethod('toc')}
          >
            <div className="neo-radio-indicator" />
            <div>
              <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TABLE OF CONTENTS</div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>SPLIT OTOMATIS PER BAB (TOC)</div>
            </div>
          </div>
        )}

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
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>SPLIT AT STYLE (DOCX/EPUB/MD)</div>
          </div>
        </div>

        {isEpub && (
          <div
            className={`neo-radio-option${(splitMethod as string) === 'paragraphs' ? ' active' : ''}`}
            onClick={() => setSplitMethod('paragraphs')}
          >
            <div className="neo-radio-indicator" />
            <div>
              <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TEXT SEARCH</div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>CARI KALIMAT, PILIH PARAGRAF</div>
            </div>
          </div>
        )}

        {isMd && (
          <div
            className={`neo-radio-option${(splitMethod as string) === 'lines' ? ' active' : ''}`}
            onClick={() => setSplitMethod('lines')}
          >
            <div className="neo-radio-indicator" />
            <div>
              <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>BY TEXT SEARCH</div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>CARI KALIMAT, PILIH BARIS</div>
            </div>
          </div>
        )}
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