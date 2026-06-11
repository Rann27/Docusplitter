import React from 'react';
import { useAppStore } from '../store/appStore';

export default function ToastContainer() {
  const toasts = useAppStore((s) => s.toasts);
  const removeToast = useAppStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="neo-toast-container">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`neo-toast ${toast.type}`}
          onClick={() => removeToast(toast.id)}
        >
          <span className="neo-toast-icon">
            {toast.type === 'success' && '✓'}
            {toast.type === 'error' && '✕'}
            {toast.type === 'info' && 'ℹ'}
          </span>
          <span className="neo-toast-message">{toast.message}</span>
        </div>
      ))}
    </div>
  );
}