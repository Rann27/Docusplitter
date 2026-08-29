import { create } from 'zustand';

export type SplitMethod = 'n_parts' | 'markers' | 'style' | 'pages' | 'paragraphs' | 'lines' | 'toc';
export type StatusState = 'idle' | 'loading' | 'splitting' | 'saving' | 'done' | 'error';
export type ToastType = 'success' | 'error' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  message: string;
}

export interface TocItem {
  index: number;
  title: string;
  href: string;
  file_name: string;
  anchor: string;
  level: number;
}

export interface DocumentInfo {
  type: string;
  html: string;
  styles: string[];
  charCount: number;
  wordCount: number;
  fileName: string;
  fileSize: string;
  pageCount?: number;
  pages?: string[];
  paragraphs?: { index: number; text: string }[];
  lines?: { index: number; text: string }[];
  toc?: TocItem[];
}

export interface SplitPart {
  index: number;
  startChar: number;
  endChar: number;
  html: string;
  headingText?: string;
  startPage?: number;
  endPage?: number;
}

export interface SplitResult {
  parts: SplitPart[];
  totalParts: number;
}

export interface AppState {
  // Document
  filePath: string | null;
  document: DocumentInfo | null;

  // Split
  splitMethod: SplitMethod;
  nParts: number;
  marker: string;
  selectedStyle: string;
  scannedStyles: string[];
  splitResult: SplitResult | null;
  pdfSplitPoints: number[];
  epubSearchQuery: string;
  epubSplitPoints: number[];
  epubTocSplitPoints: number[];
  mdSearchQuery: string;
  mdSplitPoints: number[];

  // Output
  outputFormat: string;
  outputPath: string;
  outputPathIsAuto: boolean;
  epubTxtAddBlankLine: boolean;
  renameByHeading: boolean;
  addPrefixNumber: boolean;

  // UI
  status: StatusState;
  statusMessage: string;
  progressCurrent: number;
  progressTotal: number;
  theme: 'light' | 'dark';
  sidebarCollapsed: boolean;
  toasts: Toast[];

  // Actions
  setFilePath: (path: string | null) => void;
  setDocument: (doc: DocumentInfo | null) => void;
  setSplitMethod: (method: SplitMethod) => void;
  setNParts: (n: number) => void;
  setMarker: (marker: string) => void;
  setSelectedStyle: (style: string) => void;
  setScannedStyles: (styles: string[]) => void;
  setSplitResult: (result: SplitResult | null) => void;
  setPdfSplitPoints: (points: number[]) => void;
  togglePdfSplitPoint: (page: number) => void;
  setEpubSearchQuery: (query: string) => void;
  setEpubSplitPoints: (points: number[]) => void;
  toggleEpubSplitPoint: (index: number) => void;
  setEpubTocSplitPoints: (points: number[]) => void;
  toggleEpubTocSplitPoint: (index: number) => void;
  selectAllEpubTocSplitPoints: () => void;
  clearAllEpubTocSplitPoints: () => void;
  setMdSearchQuery: (query: string) => void;
  setMdSplitPoints: (points: number[]) => void;
  toggleMdSplitPoint: (index: number) => void;
  setOutputFormat: (format: string) => void;
  setOutputPath: (path: string) => void;
  setOutputPathAuto: (path: string) => void;
  setEpubTxtAddBlankLine: (value: boolean) => void;
  setRenameByHeading: (value: boolean) => void;
  setAddPrefixNumber: (value: boolean) => void;
  setStatus: (status: StatusState, message?: string) => void;
  setProgress: (current: number, total: number) => void;
  setTheme: (theme: 'light' | 'dark') => void;
  toggleSidebar: () => void;
  addToast: (type: ToastType, message: string) => void;
  removeToast: (id: string) => void;
  resetDocument: () => void;
}

let toastCounter = 0;
let statusResetTimer: ReturnType<typeof setTimeout> | null = null;

export const useAppStore = create<AppState>((set) => ({
  // Document
  filePath: null,
  document: null,

  // Split
  splitMethod: 'n_parts',
  nParts: 5,
  marker: '',
  selectedStyle: '',
  scannedStyles: [],
  splitResult: null,
  pdfSplitPoints: [],
  epubSearchQuery: '',
  epubSplitPoints: [],
  epubTocSplitPoints: [],
  mdSearchQuery: '',
  mdSplitPoints: [],

  // Output
  outputFormat: 'same',
  outputPath: '',
  outputPathIsAuto: false,
  epubTxtAddBlankLine: false,
  renameByHeading: false,
  addPrefixNumber: false,

  // UI
  status: 'idle',
  statusMessage: '',
  progressCurrent: 0,
  progressTotal: 0,
  theme: 'light',
  sidebarCollapsed: false,
  toasts: [],

  // Actions
  setFilePath: (path) => set({ filePath: path }),
  setDocument: (doc) => set({
    document: doc,
    epubTocSplitPoints: doc?.toc ? doc.toc.map((t) => t.index) : [],
  }),
  setSplitMethod: (method) => set({ splitMethod: method }),
  setNParts: (n) => set({ nParts: n }),
  setMarker: (marker) => set({ marker }),
  setSelectedStyle: (style) => set({ selectedStyle: style }),
  setScannedStyles: (styles) => set({ scannedStyles: styles }),
  setSplitResult: (result) => set({ splitResult: result }),
  setPdfSplitPoints: (points) => set({ pdfSplitPoints: [...points].sort((a, b) => a - b) }),
  togglePdfSplitPoint: (page) => set((state) => {
    const exists = state.pdfSplitPoints.includes(page);
    const next = exists
      ? state.pdfSplitPoints.filter((p) => p !== page)
      : [...state.pdfSplitPoints, page].sort((a, b) => a - b);
    return { pdfSplitPoints: next };
  }),
  setEpubSearchQuery: (query) => set({ epubSearchQuery: query }),
  setEpubSplitPoints: (points) => set({ epubSplitPoints: [...points].sort((a, b) => a - b) }),
  toggleEpubSplitPoint: (index) => set((state) => {
    const exists = state.epubSplitPoints.includes(index);
    const next = exists
      ? state.epubSplitPoints.filter((p) => p !== index)
      : [...state.epubSplitPoints, index].sort((a, b) => a - b);
    return { epubSplitPoints: next };
  }),
  setEpubTocSplitPoints: (points) => set({ epubTocSplitPoints: [...points].sort((a, b) => a - b) }),
  toggleEpubTocSplitPoint: (index) => set((state) => {
    const exists = state.epubTocSplitPoints.includes(index);
    const next = exists
      ? state.epubTocSplitPoints.filter((i) => i !== index)
      : [...state.epubTocSplitPoints, index].sort((a, b) => a - b);
    return { epubTocSplitPoints: next };
  }),
  selectAllEpubTocSplitPoints: () => set((state) => ({
    epubTocSplitPoints: state.document?.toc ? state.document.toc.map((t) => t.index) : [],
  })),
  clearAllEpubTocSplitPoints: () => set({ epubTocSplitPoints: [] }),
  setMdSearchQuery: (query) => set({ mdSearchQuery: query }),
  setMdSplitPoints: (points) => set({ mdSplitPoints: [...points].sort((a, b) => a - b) }),
  toggleMdSplitPoint: (index) => set((state) => {
    const exists = state.mdSplitPoints.includes(index);
    const next = exists
      ? state.mdSplitPoints.filter((p) => p !== index)
      : [...state.mdSplitPoints, index].sort((a, b) => a - b);
    return { mdSplitPoints: next };
  }),
  setOutputFormat: (format) => set({ outputFormat: format }),
  setOutputPath: (path) => set({ outputPath: path, outputPathIsAuto: false }),
  setOutputPathAuto: (path) => set({ outputPath: path, outputPathIsAuto: true }),
  setEpubTxtAddBlankLine: (value) => set({ epubTxtAddBlankLine: value }),
  setRenameByHeading: (value) => set({ renameByHeading: value }),
  setAddPrefixNumber: (value) => set({ addPrefixNumber: value }),
  setStatus: (status, message = '') => {
    if (statusResetTimer) {
      clearTimeout(statusResetTimer);
      statusResetTimer = null;
    }

    set({ status, statusMessage: message });

    if (status === 'done') {
      statusResetTimer = setTimeout(() => {
        set({ status: 'idle', statusMessage: '' });
        statusResetTimer = null;
      }, 3000);
    }
  },
  setProgress: (current, total) => set({ progressCurrent: current, progressTotal: total }),
  setTheme: (theme) => set({ theme }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  addToast: (type, message) => {
    const id = `toast-${++toastCounter}`;
    set((state) => ({ toasts: [...state.toasts, { id, type, message }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 3000);
  },
  removeToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  resetDocument: () => set({
    filePath: null,
    document: null,
    splitResult: null,
    scannedStyles: [],
    selectedStyle: '',
    pdfSplitPoints: [],
    epubSearchQuery: '',
    epubSplitPoints: [],
    epubTocSplitPoints: [],
    mdSearchQuery: '',
    mdSplitPoints: [],
    splitMethod: 'n_parts',
    nParts: 5,
    marker: '',
    outputFormat: 'same',
    outputPath: '',
    outputPathIsAuto: false,
    epubTxtAddBlankLine: false,
    renameByHeading: false,
    addPrefixNumber: false,
    status: 'idle',
    statusMessage: '',
    progressCurrent: 0,
    progressTotal: 0,
    toasts: [],
  }),
}));