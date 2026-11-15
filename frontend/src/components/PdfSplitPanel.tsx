import React, { useEffect, useMemo, useState } from 'react';
import { useAppStore, PdfHeading, PdfSplitMode } from '../store/appStore';

const MAX_SEARCH_RESULTS = 200;

const bannerStyle: React.CSSProperties = {
  padding: '10px 12px',
  background: 'var(--color-surface-2)',
  border: '2.5px solid var(--color-border)',
  fontSize: '11px',
  textTransform: 'uppercase',
  fontWeight: 700,
  color: 'var(--color-text-muted)',
  lineHeight: 1.6,
};

const emptyTextStyle: React.CSSProperties = {
  fontSize: '11px',
  color: 'var(--color-text-muted)',
  textTransform: 'uppercase',
  padding: '4px 0',
};

const removeButtonStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  color: 'var(--color-red)',
  fontWeight: 900,
  fontSize: '14px',
  lineHeight: 1,
  padding: '0 4px',
  flexShrink: 0,
};

const truncate = (text: string, max = 90) => (text.length > max ? `${text.slice(0, max)}…` : text);

// The level most likely to be "chapters": the shallowest one that splits the
// document more than once.
function suggestedLevel(headings: PdfHeading[]): number | null {
  const levels = Array.from(new Set(headings.map((h) => h.level))).sort((a, b) => a - b);
  for (const level of levels) {
    const pages = new Set(headings.filter((h) => h.level === level && h.page > 1).map((h) => h.page));
    if (pages.size >= 2) return level;
  }
  return levels[0] ?? null;
}

interface SearchHit {
  page: number;
  line: string;
  matchStart: number;
  count: number;
}

function searchPages(pageTexts: { page: number; text: string }[], query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const { page, text } of pageTexts) {
    // Newlines become spaces (same length) so a phrase wrapped across two
    // lines still matches, while positions stay valid in the original text.
    const flat = text.replace(/\n/g, ' ').toLowerCase();
    let pos = flat.indexOf(q);
    if (pos < 0) continue;
    const first = pos;
    let count = 0;
    while (pos >= 0) {
      count += 1;
      pos = flat.indexOf(q, pos + q.length);
    }
    const lineStart = text.lastIndexOf('\n', first) + 1;
    const lineEndRaw = text.indexOf('\n', first);
    const lineEnd = lineEndRaw < 0 ? text.length : lineEndRaw;
    hits.push({ page, line: text.slice(lineStart, lineEnd), matchStart: first - lineStart, count });
    if (hits.length >= MAX_SEARCH_RESULTS) break;
  }
  return hits;
}

function HighlightedLine({ line, start, length }: { line: string; start: number; length: number }) {
  // Keep the match visible in long lines by trimming around it.
  const from = Math.max(0, start - 30);
  const to = Math.min(line.length, start + length + 50);
  const end = Math.min(start + length, line.length);
  return (
    <span style={{ lineHeight: 1.4 }}>
      {from > 0 && '…'}
      {line.slice(from, start)}
      <span style={{ background: 'var(--color-yellow)', color: '#111111', fontWeight: 700 }}>
        {line.slice(start, end)}
      </span>
      {line.slice(end, to)}
      {to < line.length && '…'}
    </span>
  );
}

export default function PdfSplitPanel() {
  const {
    document: docInfo,
    pdfSplitPoints,
    pdfSplitLabels,
    pdfSplitMode,
    pdfSearchQuery,
    pdfHeadingSource,
    setSplitResult,
    togglePdfSplitPoint,
    addPdfSplitPoints,
    clearPdfSplitPoints,
    setPdfSplitMode,
    setPdfSearchQuery,
    setPdfHeadingSource,
    addToast,
  } = useAppStore();
  const [pageInput, setPageInput] = useState('');

  const totalPages = docInfo?.pageCount ?? 0;
  const hasTextLayer = docInfo?.hasTextLayer ?? false;
  const outline = docInfo?.outline ?? [];
  const detected = docInfo?.headings ?? [];
  const headings = pdfHeadingSource === 'outline' && outline.length > 0 ? outline : detected;

  // Part 1 always starts on page 1, which can't be a split point. When other
  // parts are named after headings, name it after the first heading on page 1.
  const firstPartLabel = useMemo(() => {
    if (Object.keys(pdfSplitLabels).length === 0) return null;
    return headings.find((h) => h.page === 1)?.text || 'Cover';
  }, [pdfSplitLabels, headings]);

  // Recompute parts from split points; PDF splitting needs no backend round trip.
  useEffect(() => {
    if (!totalPages) return;
    const allStarts = [1, ...pdfSplitPoints];
    const parts = allStarts.map((start, i) => {
      const end = i + 1 < allStarts.length ? allStarts[i + 1] - 1 : totalPages;
      const label = start === 1 ? firstPartLabel : pdfSplitLabels[start];
      return {
        index: i + 1,
        startPage: start,
        endPage: end,
        startChar: 0,
        endChar: 0,
        html: '',
        headingText: label || (end > start ? `Pages ${start}-${end}` : `Page ${start}`),
      };
    });
    setSplitResult({ parts, totalParts: parts.length });
  }, [pdfSplitPoints, pdfSplitLabels, firstPartLabel, totalPages]); // eslint-disable-line react-hooks/exhaustive-deps

  const searchHits = useMemo(
    () => (pdfSplitMode === 'search' ? searchPages(docInfo?.pageTexts ?? [], pdfSearchQuery) : []),
    [pdfSplitMode, docInfo?.pageTexts, pdfSearchQuery],
  );

  const levels = useMemo(() => {
    const counts = new Map<number, number>();
    headings.forEach((h) => counts.set(h.level, (counts.get(h.level) ?? 0) + 1));
    return Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  }, [headings]);

  const selectLevel = (level: number, source: PdfHeading[] = headings) => {
    addPdfSplitPoints(source.filter((h) => h.level === level).map((h) => ({ page: h.page, label: h.text })));
  };

  const switchMode = (mode: PdfSplitMode) => {
    setPdfSplitMode(mode);
    // First visit to headings with nothing chosen yet: pre-select the likely chapter level.
    if (mode === 'headings' && pdfSplitPoints.length === 0) {
      const level = suggestedLevel(headings);
      if (level !== null) selectLevel(level);
    }
  };

  const addPageFromInput = () => {
    const num = parseInt(pageInput, 10);
    if (!Number.isFinite(num) || num < 2 || num > totalPages) {
      addToast('error', `PAGE MUST BE BETWEEN 2 AND ${totalPages}`);
      return;
    }
    togglePdfSplitPoint(num);
    setPageInput('');
  };

  const modeOption = (mode: PdfSplitMode, title: string, subtitle: string) => (
    <div
      className={`neo-radio-option${pdfSplitMode === mode ? ' active' : ''}`}
      onClick={() => switchMode(mode)}
    >
      <div className="neo-radio-indicator" />
      <div>
        <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px' }}>{title}</div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{subtitle}</div>
      </div>
    </div>
  );

  const noTextLayerBanner = (
    <div style={bannerStyle}>
      PDF INI TIDAK PUNYA TEXT LAYER (KEMUNGKINAN HASIL SCAN), JADI TEKSNYA TIDAK BISA DIBACA.
      GUNAKAN SPLIT BY PAGE NUMBER, ATAU OCR PDF-NYA DULU.
    </div>
  );

  const listRowStyle = (active: boolean, disabled = false): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 10px',
    background: active ? 'var(--color-primary)' : 'var(--color-surface-2)',
    border: '2.5px solid var(--color-border)',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    fontSize: '11px',
  });

  const pageBadge = (page: number, active: boolean) => (
    <span style={{
      fontWeight: 900,
      whiteSpace: 'nowrap',
      fontSize: '10px',
      padding: '2px 6px',
      border: `1.5px solid ${active ? '#111111' : 'var(--color-border)'}`,
      color: active ? '#111111' : 'var(--color-text-muted)',
    }}>
      P.{page}
    </span>
  );

  const checkMark = (active: boolean) => (
    <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: active ? '#111111' : 'var(--color-text-muted)' }}>
      {active ? '✓' : '+'}
    </span>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="neo-h2" style={{ textTransform: 'uppercase' }}>SPLIT METHOD</div>

      <div className="neo-radio-group">
        {modeOption('pages', 'BY PAGE NUMBER', 'KLIK HALAMAN ATAU KETIK NOMOR')}
        {modeOption('search', 'BY TEXT SEARCH', 'CARI KALIMAT, PILIH HALAMAN')}
        {modeOption('headings', 'BY HEADINGS', 'DETEKSI JUDUL BAB OTOMATIS')}
      </div>

      {/* ── By page number ── */}
      {pdfSplitMode === 'pages' && (
        <>
          <div style={bannerStyle}>
            KLIK HALAMAN DI PREVIEW ATAU KETIK NOMOR DI BAWAH.
            SETIAP HALAMAN YANG DITANDAI MEMULAI PART BARU.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label className="neo-caption">TAMBAH SPLIT POINT</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="number"
                className="neo-input"
                style={{ flex: 1 }}
                placeholder={`2 – ${totalPages}`}
                min={2}
                max={totalPages}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addPageFromInput(); }}
              />
              <button
                className="neo-button small"
                onClick={addPageFromInput}
                style={{ whiteSpace: 'nowrap', padding: '0 12px' }}
              >
                + ADD
              </button>
            </div>
            <div style={{ fontSize: '10px', color: 'var(--color-text-subtle)', textTransform: 'uppercase' }}>
              TEKAN ENTER ATAU KLIK ADD
            </div>
          </div>
        </>
      )}

      {/* ── By text search ── */}
      {pdfSplitMode === 'search' && (!hasTextLayer ? noTextLayerBanner : (
        <>
          <div style={bannerStyle}>
            KETIK KALIMAT UNTUK MENCARI DI SELURUH HALAMAN (SEPERTI CTRL+F).
            KLIK HASIL UNTUK MEMULAI PART BARU DI HALAMAN ITU.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label className="neo-caption">CARI KALIMAT</label>
            <input
              type="text"
              className="neo-input"
              placeholder="KETIK KATA ATAU KALIMAT..."
              value={pdfSearchQuery}
              onChange={(e) => setPdfSearchQuery(e.target.value)}
            />
          </div>
          {pdfSearchQuery.trim() && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label className="neo-caption">
                HASIL PENCARIAN ({searchHits.length}{searchHits.length >= MAX_SEARCH_RESULTS ? '+' : ''} HALAMAN)
              </label>
              {searchHits.length === 0 ? (
                <div style={emptyTextStyle}>TIDAK ADA HALAMAN YANG COCOK</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '260px', overflowY: 'auto' }}>
                  {searchHits.map((hit) => {
                    const isPageOne = hit.page === 1;
                    const active = pdfSplitPoints.includes(hit.page);
                    return (
                      <div
                        key={hit.page}
                        onClick={() => {
                          if (isPageOne) return;
                          if (active) togglePdfSplitPoint(hit.page);
                          else togglePdfSplitPoint(hit.page, truncate(hit.line.trim(), 80));
                        }}
                        title={isPageOne ? 'HALAMAN 1 SELALU AWAL PART 1' : undefined}
                        style={listRowStyle(active, isPageOne)}
                      >
                        {checkMark(active)}
                        {pageBadge(hit.page, active)}
                        <span style={{ color: active ? '#111111' : 'var(--color-text)', flex: 1, minWidth: 0, wordBreak: 'break-word' }}>
                          <HighlightedLine line={hit.line} start={hit.matchStart} length={pdfSearchQuery.trim().length} />
                        </span>
                        {hit.count > 1 && (
                          <span style={{ fontSize: '10px', fontWeight: 700, whiteSpace: 'nowrap', color: active ? '#111111' : 'var(--color-text-muted)' }}>
                            {hit.count}×
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      ))}

      {/* ── By headings ── */}
      {pdfSplitMode === 'headings' && (!hasTextLayer && outline.length === 0 ? noTextLayerBanner : (
        <>
          <div style={bannerStyle}>
            {pdfHeadingSource === 'outline' && outline.length > 0
              ? 'JUDUL DIAMBIL DARI BOOKMARK BAWAAN PDF. '
              : 'JUDUL DITEBAK DARI UKURAN & KETEBALAN FONT. PERIKSA HASILNYA. '}
            KLIK JUDUL UNTUK MEMULAI PART BARU DI HALAMANNYA. NAMA PART MENGIKUTI JUDUL.
          </div>

          {outline.length > 0 && (
            <div style={{ display: 'flex', gap: '6px' }}>
              {(['outline', 'detected'] as const).map((source) => {
                const active = pdfHeadingSource === source;
                return (
                  <button
                    key={source}
                    className="neo-button small"
                    style={{
                      flex: 1,
                      padding: '4px 8px',
                      fontSize: '10px',
                      background: active ? 'var(--color-primary)' : 'var(--color-surface-2)',
                      color: active ? '#111111' : 'var(--color-text)',
                    }}
                    onClick={() => setPdfHeadingSource(source)}
                  >
                    {source === 'outline' ? `BOOKMARK PDF (${outline.length})` : `DETEKSI FONT (${detected.length})`}
                  </button>
                );
              })}
            </div>
          )}

          {headings.length === 0 ? (
            <div style={emptyTextStyle}>TIDAK ADA JUDUL YANG TERDETEKSI DI PDF INI</div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                <label className="neo-caption">PILIH PER LEVEL</label>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {levels.map(([level, count]) => (
                    <button
                      key={level}
                      className="neo-button small"
                      style={{ padding: '2px 8px', fontSize: '10px' }}
                      onClick={() => selectLevel(level)}
                      title={`Tambahkan semua judul level ${level}`}
                    >
                      + H{level} ({count})
                    </button>
                  ))}
                  <button
                    className="neo-button small"
                    style={{ padding: '2px 8px', fontSize: '10px' }}
                    onClick={clearPdfSplitPoints}
                  >
                    CLEAR
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '300px', overflowY: 'auto' }}>
                {headings.map((h) => {
                  const isPageOne = h.page === 1;
                  const active = pdfSplitPoints.includes(h.page) && pdfSplitLabels[h.page] === h.text;
                  const indent = Math.max(0, (h.level - 1) * 12);
                  return (
                    <div
                      key={`${h.index}-${h.page}`}
                      onClick={() => { if (!isPageOne) togglePdfSplitPoint(h.page, h.text); }}
                      title={isPageOne ? 'HALAMAN 1 SELALU AWAL PART 1' : undefined}
                      style={{ ...listRowStyle(active, isPageOne), paddingLeft: `${10 + indent}px` }}
                    >
                      {checkMark(active)}
                      {pageBadge(h.page, active)}
                      <span style={{ fontSize: '9px', fontWeight: 900, color: active ? '#111111' : 'var(--color-text-subtle)' }}>
                        H{h.level}
                      </span>
                      <span style={{ color: active ? '#111111' : 'var(--color-text)', fontWeight: 700, lineHeight: 1.4, wordBreak: 'break-word' }}>
                        {truncate(h.text, 100)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      ))}

      {/* Split points (shared by all modes) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label className="neo-caption">SPLIT POINTS ({pdfSplitPoints.length})</label>
          {pdfSplitPoints.length > 0 && pdfSplitMode !== 'headings' && (
            <button
              className="neo-button small"
              style={{ padding: '2px 8px', fontSize: '10px' }}
              onClick={clearPdfSplitPoints}
            >
              CLEAR
            </button>
          )}
        </div>
        {pdfSplitPoints.length === 0 ? (
          <div style={emptyTextStyle}>BELUM ADA — DOKUMEN JADI 1 PART</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }}>
            {pdfSplitPoints.map((page) => (
              <div
                key={page}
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
                <span style={{ lineHeight: 1.4, minWidth: 0, wordBreak: 'break-word' }}>
                  HALAMAN {page}
                  {pdfSplitLabels[page] && (
                    <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}> — {truncate(pdfSplitLabels[page], 50)}</span>
                  )}
                </span>
                <button style={removeButtonStyle} onClick={() => togglePdfSplitPoint(page)}>✕</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
