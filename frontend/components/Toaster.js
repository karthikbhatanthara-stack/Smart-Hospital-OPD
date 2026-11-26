'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';

import { TOAST_EVENT } from '../lib/toast';

let nextId = 1;

export default function Toaster() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    function handle(event) {
      const detail = event.detail || {};
      if (!detail.message) return;
      const id = nextId++;
      setToasts((current) => [...current.slice(-2), { id, ...detail }]);

      window.setTimeout(() => {
        setToasts((current) => current.filter((item) => item.id !== id));
      }, 4200);
    }

    window.addEventListener(TOAST_EVENT, handle);
    return () => window.removeEventListener(TOAST_EVENT, handle);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className={`toast${item.tone === 'error' ? ' toast--error' : ''}`}>
          {item.tone === 'error' ? <AlertCircle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}
