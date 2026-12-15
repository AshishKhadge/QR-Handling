import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FiAlertTriangle, FiBell, FiCheckCircle, FiInfo, FiX } from 'react-icons/fi';

const ToastContext = createContext(null);

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    ({ title, message = '', type = 'info', duration = 4500 }) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, title, message, type }, ...prev].slice(0, 4));
      if (duration > 0) {
        setTimeout(() => removeToast(id), duration);
      }
      return id;
    },
    [removeToast]
  );

  const iconMap = {
    success: <FiCheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />,
    error: <FiAlertTriangle className="w-5 h-5 text-red-600 shrink-0" />,
    warning: <FiBell className="w-5 h-5 text-[#D5A64A] shrink-0" />,
    info: <FiInfo className="w-5 h-5 text-[#722f37] shrink-0" />,
  };

  const borderMap = {
    success: 'border-l-4 border-l-emerald-600',
    error: 'border-l-4 border-l-red-600',
    warning: 'border-l-4 border-l-[#D5A64A]',
    info: 'border-l-4 border-l-[#722f37]',
  };

  return (
    <ToastContext.Provider value={{ addToast, removeToast }}>
      {children}
      <div className="fixed top-4 right-4 z-[90] flex flex-col gap-2.5 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 40, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.96 }}
              className={`pointer-events-auto bg-[#fbf8f2] border border-[#b7a89a]/50 shadow-editorial rounded-xl p-3.5 flex items-start gap-3 ${
                borderMap[toast.type] || borderMap.info
              }`}
            >
              {iconMap[toast.type] || iconMap.info}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[#35251E] leading-snug">{toast.title}</p>
                {toast.message && (
                  <p className="text-xs text-[#5c4b43] mt-0.5 leading-relaxed">{toast.message}</p>
                )}
              </div>
              <button
                onClick={() => removeToast(toast.id)}
                className="text-[#8d7d6f] hover:text-[#722f37] p-0.5 rounded"
                aria-label="Close notification"
              >
                <FiX className="w-4 h-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);
