import { createContext, useCallback, useContext, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const reduced = useReducedMotion();
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message, type = "info", duration = 4500) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      if (duration > 0) {
        setTimeout(() => removeToast(id), duration);
      }
      return id;
    },
    [removeToast]
  );

  const toast = {
    success: (msg) => addToast(msg, "success"),
    error: (msg) => addToast(msg, "error", 6000),
    info: (msg) => addToast(msg, "info"),
  };

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed left-3 right-3 top-3 z-50 flex flex-col gap-2.5 sm:left-auto sm:right-4 sm:top-4 sm:w-full sm:max-w-sm"
      >
        <AnimatePresence>
          {toasts.map((item) => {
            const styles = {
              success: "border-emerald-200 bg-white/95 text-navy-900 shadow-lg backdrop-blur-md",
              error: "border-rose-200 bg-white/95 text-navy-900 shadow-lg backdrop-blur-md",
              info: "border-brand-200 bg-white/95 text-navy-900 shadow-lg backdrop-blur-md",
            };
            const icon =
              item.type === "success" ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              ) : item.type === "error" ? (
                <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
              ) : (
                <Info className="h-5 w-5 shrink-0 text-brand-600" />
              );
            return (
              <motion.div
                key={item.id}
                initial={reduced ? false : { opacity: 0, x: 24, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reduced ? undefined : { opacity: 0, x: 20, scale: 0.96 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 sm:p-4 ${styles[item.type]}`}
              >
                {icon}
                <p className="flex-1 text-sm font-medium leading-snug">{item.message}</p>
                <button
                  type="button"
                  onClick={() => removeToast(item.id)}
                  className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-navy-900"
                  aria-label="Dismiss notification"
                >
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return ctx;
}
