import { useCallback } from 'react';

declare global {
  interface Window {
    pywebview?: {
      api: any;
    };
  }
}

export function usePyWebView() {
  const getApi = useCallback(() => {
    return window.pywebview?.api;
  }, []);

  const waitForApi = useCallback((): Promise<any> => {
    return new Promise((resolve) => {
      if (window.pywebview?.api) {
        resolve(window.pywebview.api);
        return;
      }
      const checkInterval = setInterval(() => {
        if (window.pywebview?.api) {
          clearInterval(checkInterval);
          resolve(window.pywebview.api);
        }
      }, 100);
      // Timeout after 30 seconds
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve(null);
      }, 30000);
    });
  }, []);

  const openFileDialog = useCallback(async (): Promise<string | null> => {
    const api = await waitForApi();
    if (!api) return null;
    try {
      return await api.open_file_dialog();
    } catch {
      return null;
    }
  }, [waitForApi]);

  const openFolderDialog = useCallback(async (): Promise<string | null> => {
    const api = await waitForApi();
    if (!api) return null;
    try {
      return await api.open_folder_dialog();
    } catch {
      return null;
    }
  }, [waitForApi]);

  const loadDocument = useCallback(async (filePath: string) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.load_document(filePath);
  }, [waitForApi]);

  const dropFile = useCallback(async (filePath: string) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.drop_file(filePath);
  }, [waitForApi]);

  const splitByN = useCallback(async (filePath: string, n: number) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.split_by_n(filePath, n);
  }, [waitForApi]);

  const splitByMarkers = useCallback(async (filePath: string, marker: string) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.split_by_markers(filePath, marker);
  }, [waitForApi]);

  const splitByStyle = useCallback(async (filePath: string, styleName: string) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.split_by_style(filePath, styleName);
  }, [waitForApi]);

  const splitByParagraphs = useCallback(async (filePath: string, splitIndices: number[]) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.split_by_paragraphs(filePath, splitIndices);
  }, [waitForApi]);

  const splitByLines = useCallback(async (filePath: string, splitIndices: number[]) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.split_by_lines(filePath, splitIndices);
  }, [waitForApi]);

  const splitByToc = useCallback(async (filePath: string, selectedTocIndices?: number[]) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.split_by_toc(filePath, selectedTocIndices);
  }, [waitForApi]);

  const scanStyles = useCallback(async (filePath: string) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.scan_styles(filePath);
  }, [waitForApi]);

  const saveSplit = useCallback(async (
    filePath: string,
    method: string,
    params: Record<string, any>,
    outputFormat: string,
    outputPath: string
  ) => {
    const api = await waitForApi();
    if (!api) throw new Error('API not available');
    return await api.save_split(filePath, method, params, outputFormat, outputPath);
  }, [waitForApi]);

  const getConfig = useCallback(async () => {
    const api = await waitForApi();
    if (!api) return null;
    try {
      return await api.get_config();
    } catch {
      return null;
    }
  }, [waitForApi]);

  const saveConfig = useCallback(async (config: Record<string, any>) => {
    const api = await waitForApi();
    if (!api) return false;
    try {
      return await api.save_config(config);
    } catch {
      return false;
    }
  }, [waitForApi]);

  const updateConfig = useCallback(async (updates: Record<string, any>) => {
    const api = await waitForApi();
    if (!api) return false;
    try {
      return await api.update_config(updates);
    } catch {
      return false;
    }
  }, [waitForApi]);

  return {
    getApi,
    waitForApi,
    openFileDialog,
    openFolderDialog,
    loadDocument,
    dropFile,
    splitByN,
    splitByMarkers,
    splitByStyle,
    splitByParagraphs,
    splitByLines,
    splitByToc,
    scanStyles,
    saveSplit,
    getConfig,
    saveConfig,
    updateConfig,
  };
}