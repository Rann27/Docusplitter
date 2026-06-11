import React, { useEffect } from 'react';
import type { AppProps } from 'next/app';
import '../styles/globals.css';
import { usePyWebView } from '../hooks/usePyWebView';
import { useAppStore } from '../store/appStore';

export default function App({ Component, pageProps }: AppProps) {
  const setTheme = useAppStore((s) => s.setTheme);
  const setOutputPath = useAppStore((s) => s.setOutputPath);
  const setSplitMethod = useAppStore((s) => s.setSplitMethod);
  const setNParts = useAppStore((s) => s.setNParts);
  const setMarker = useAppStore((s) => s.setMarker);
  const setSelectedStyle = useAppStore((s) => s.setSelectedStyle);
  const { getConfig } = usePyWebView();

  useEffect(() => {
    // Load saved config
    const loadConfig = async () => {
      const config = await getConfig();
      if (config) {
        if (config.theme) {
          setTheme(config.theme);
          globalThis.document.documentElement.setAttribute('data-theme', config.theme);
        }
        if (config.lastOutputPath) setOutputPath(config.lastOutputPath);
        if (config.lastSplitMethod) setSplitMethod(config.lastSplitMethod);
        if (config.lastNParts) setNParts(config.lastNParts);
        if (config.lastMarker) setMarker(config.lastMarker);
        if (config.lastStyle) setSelectedStyle(config.lastStyle);
      }
    };
    loadConfig();
  }, [getConfig, setTheme, setOutputPath, setSplitMethod, setNParts, setMarker, setSelectedStyle]);

  return <Component {...pageProps} />;
}