import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  toast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => undefined });

const DEFAULT_DURATION = 4000;
const ERROR_DURATION = 6000;

/** 自动消失的轻量 Toast 通知，替代阻塞式 window.alert */
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setItems(prev => prev.filter(item => item.id !== id));
  }, []);

  const toast = useCallback((message: string, type: ToastType = 'info') => {
    if (!message) return;
    const id = ++seq.current;
    setItems(prev => [...prev.slice(-4), { id, message, type }]);
    const timer = setTimeout(() => dismiss(id), type === 'error' ? ERROR_DURATION : DEFAULT_DURATION);
    timers.current.set(id, timer);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="toast-container" role="status" aria-live="polite" aria-atomic="false">
        {items.map(item => (
          <div
            key={item.id}
            className={`toast toast-${item.type}`}
            onClick={() => dismiss(item.id)}
            title="点击关闭"
          >
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
