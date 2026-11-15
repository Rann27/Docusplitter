import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { usePyWebView } from '../hooks/usePyWebView';

export default function Topbar() {
  const docInfo = useAppStore((s) => s.document);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const { updateConfig } = usePyWebView();

  const toggleTheme = () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
    globalThis.document.documentElement.setAttribute('data-theme', newTheme);
    updateConfig({ theme: newTheme });
  };

  return (
    <div className="neo-topbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <span className="neo-topbar-logo">DOCUSPLITTER</span>
        {docInfo && (
          <span className="neo-badge primary" style={{ color: '#111111' }}>
            {docInfo.type.toUpperCase()}
          </span>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <button
          onClick={toggleTheme}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--color-topbar-fg)',
            display: 'flex',
            alignItems: 'center',
            padding: '4px',
          }}
        >
          {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
        </button>
      </div>
    </div>
  );
}