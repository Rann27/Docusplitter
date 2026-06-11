import React from 'react';
import { useAppStore } from '../store/appStore';

export default function StatusBar() {
  const status = useAppStore((s) => s.status);
  const statusMessage = useAppStore((s) => s.statusMessage);
  const document = useAppStore((s) => s.document);
  const splitResult = useAppStore((s) => s.splitResult);

  const statusLabel: Record<string, string> = {
    idle: 'IDLE',
    loading: 'LOADING',
    splitting: 'SPLITTING',
    saving: 'SAVING',
    done: 'DONE',
    error: 'ERROR',
  };

  return (
    <div className="neo-status-bar">
      <div className="neo-status-bar-left">
        <div className="neo-status-indicator">
          <div className={`neo-status-dot ${status}`} />
          {statusLabel[status] || status.toUpperCase()}
        </div>
        {statusMessage && (
          <span className="neo-status-info">{statusMessage}</span>
        )}
      </div>
      <div className="neo-status-bar-right">
        {document && (
          <span className="neo-status-info">
            {document.fileName} • {document.type.toUpperCase()} • {document.fileSize} • ~{document.wordCount.toLocaleString()} WORDS
          </span>
        )}
        {splitResult && (
          <span className="neo-status-info">
            {splitResult.totalParts} PARTS
          </span>
        )}
        <span className="neo-status-version">v1.0.0</span>
      </div>
    </div>
  );
}