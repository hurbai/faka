import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Check, AlertCircle, Info, X } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export const useToast = () => useContext(ToastContext);

const MAX_TOASTS = 3;
const TOAST_DURATION_MS = 3000;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());
  const nextIdRef = useRef(1);

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleDismiss = useCallback(
    (id: number) => {
      const existing = timersRef.current.get(id);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, TOAST_DURATION_MS);
      timersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    return () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current.clear();
    };
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info') => {
      const trimmed = message.trim();
      if (!trimmed) return;

      setToasts((prev) => {
        const duplicate = prev.find((t) => t.message === trimmed && t.type === type);
        if (duplicate) {
          scheduleDismiss(duplicate.id);
          return prev;
        }

        const id = nextIdRef.current++;
        scheduleDismiss(id);

        let next = [...prev, { id, type, message: trimmed }];
        if (next.length > MAX_TOASTS) {
          const evicted = next.slice(0, next.length - MAX_TOASTS);
          evicted.forEach((item) => {
            const timer = timersRef.current.get(item.id);
            if (timer !== undefined) {
              window.clearTimeout(timer);
              timersRef.current.delete(item.id);
            }
          });
          next = next.slice(next.length - MAX_TOASTS);
        }
        return next;
      });
    },
    [scheduleDismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999] flex flex-col items-center gap-2 max-w-[min(420px,calc(100vw-2rem))] pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-[12px] text-[13px] leading-snug max-w-full"
            style={{
              backgroundColor: 'var(--ui-surface)',
              border: '1px solid var(--ui-border-strong)',
              boxShadow: 'var(--ui-shadow-md)',
              color: 'var(--ui-fg)',
            }}
          >
            {t.type === 'success' && (
              <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-success)' }} />
            )}
            {t.type === 'error' && (
              <AlertCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-danger)' }} />
            )}
            {t.type === 'info' && (
              <Info className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-accent)' }} />
            )}
            <span className="min-w-0 break-words">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="p-0.5 rounded-[6px] opacity-60 hover:opacity-100 transition-opacity shrink-0 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
