import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

interface AnimatedModalProps {
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  backdropClassName?: string;
  panelClassName?: string;
  closeOnBackdrop?: boolean;
  ariaLabel?: string;
  children: React.ReactNode;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function AnimatedModal({
  open,
  onClose,
  maxWidthClass = 'max-w-lg',
  backdropClassName = 'bg-slate-900/50 backdrop-blur-[1px]',
  panelClassName = 'bg-white rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/10 overflow-hidden',
  closeOnBackdrop = true,
  ariaLabel,
  children,
}: AnimatedModalProps) {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  const modalNode = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="animated-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onClick={() => {
            if (closeOnBackdrop) onClose();
          }}
          className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto ${
            closeOnBackdrop ? 'cursor-pointer' : 'cursor-default'
          } ${backdropClassName}`}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} max-h-[92dvh] flex flex-col cursor-default will-change-transform ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
