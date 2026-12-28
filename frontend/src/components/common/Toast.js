import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import DialogBehavior from './DialogBehavior';

const ToastContext = createContext(null);
let nextToastId = 0;
let announce = null;

// A refused save, said in the page instead of a browser alert. It stays until it is dismissed. Without the provider
// (a single page in a test) the browser's own alert is the fallback, so the message is never lost.
export function notifyError(message) {
  if (announce) announce(message, 'error', 0);
  else window.alert(message);
}

// The one provider around the whole app, so the shared dialog behaviour is mounted here once.
export function ToastProvider({ children }) {
  const { t } = useLocale();
  const [items, setItems] = useState([]);
  const dismiss = useCallback((id) => setItems((current) => current.filter((item) => item.id !== id)), []);
  const showToast = useCallback((message, type = 'success', duration = 5000) => {
    const id = ++nextToastId;
    setItems((current) => [...current, { id, message, type }]);
    if (duration > 0) window.setTimeout(() => dismiss(id), duration);
    return id;
  }, [dismiss]);
  useEffect(() => {
    announce = showToast;
    return () => { announce = null; };
  }, [showToast]);
  const value = useMemo(() => ({ showToast, dismiss }), [showToast, dismiss]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <DialogBehavior />
      <div className="toast-region" aria-live="polite" aria-relevant="additions removals">
        {items.map((item) => <div key={item.id} role={item.type === 'error' ? 'alert' : 'status'} className={`toast toast-${item.type}`}>
          <span>{item.message}</span><button type="button" aria-label={t('common.toast.dismiss')} onClick={() => dismiss(item.id)}>×</button>
        </div>)}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast() must be used inside <ToastProvider>');
  return context;
}
