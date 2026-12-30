import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

type Toast = { message: string; action?: { label: string; run: () => void } };
const ToastContext = createContext<(t: Toast) => void>(() => {});

/** One toast at a time, 5 seconds (the Mark paid "Undo" window). */
export function ToastProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback((t: Toast) => {
    clearTimeout(timer.current);
    setToast(t);
    timer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 lg:bottom-6">
        {toast && (
          <div className="pointer-events-auto flex items-center gap-4 rounded-full bg-inverse px-5 py-3 text-[15px] text-on-inverse">
            <span>{toast.message}</span>
            {toast.action && (
              <button
                className="font-semibold underline"
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
