import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FiX } from 'react-icons/fi';

export default function Modal({ isOpen, onClose, title, subtitle = '', children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#35251E]/60 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.98 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className={`relative z-10 w-full ${maxWidth} bg-[#fbf8f2] border border-[#b7a89a]/60 rounded-t-3xl sm:rounded-2xl shadow-editorial overflow-hidden max-h-[92vh] sm:max-h-[90vh] flex flex-col`}
          >
            {/* Mobile bottom-sheet drag indicator */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-[#e8dcc6]/65">
              <span className="w-10 h-1 rounded-full bg-[#b7a89a]/80" />
            </div>

            <div className="px-5 sm:px-6 py-3.5 sm:py-4 bg-[#e8dcc6]/65 border-b border-[#b7a89a]/40 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-serif text-lg sm:text-xl font-bold text-[#722f37] leading-snug">
                  {title}
                </h3>
                {subtitle && (
                  <p className="text-xs text-[#5c4b43] mt-0.5 line-clamp-2">{subtitle}</p>
                )}
              </div>
              <button
                onClick={onClose}
                className="p-2 rounded-xl text-[#5c4b43] hover:text-[#722f37] hover:bg-[#b7a89a]/20 transition shrink-0"
                aria-label="Close dialog"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 sm:p-6 pb-safe overflow-y-auto">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
