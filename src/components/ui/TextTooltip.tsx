import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface TextTooltipProps {
  content: string;
  hint?: string;
  onlyWhenTruncated?: boolean;
  minLength?: number;
  className?: string;
  children: (triggerProps: {
    ref: React.RefObject<HTMLElement | null>;
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onFocus: () => void;
    onBlur: () => void;
    'aria-describedby': string | undefined;
  }) => React.ReactNode;
}

export function TextTooltip({
  content,
  hint,
  onlyWhenTruncated = true,
  minLength = 40,
  children,
}: TextTooltipProps) {
  const tooltipId = useId();
  const triggerRef = useRef<HTMLElement | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  } | null>(null);

  const openTooltip = useCallback(() => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const el = triggerRef.current;
    if (!el) return;

    if (onlyWhenTruncated) {
      const isTruncated = el.scrollWidth > el.clientWidth + 1;
      if (!isTruncated && trimmed.length < minLength) return;
    }

    const rect = el.getBoundingClientRect();
    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' = spaceAbove > 140 ? 'top' : 'bottom';
    const maxCenterX = Math.max(180, window.innerWidth - 180);
    const left = Math.min(Math.max(180, rect.left + rect.width / 2), maxCenterX);
    const top = placement === 'top' ? rect.top - 8 : rect.bottom + 8;

    setCoords({ top, left, placement });
  }, [content, minLength, onlyWhenTruncated]);

  const closeTooltip = useCallback(() => {
    setCoords(null);
  }, []);

  useEffect(() => {
    if (!coords) return;
    const handleScrollOrResize = () => setCoords(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCoords(null);
    };
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [coords]);

  return (
    <>
      {children({
        ref: triggerRef,
        onMouseEnter: openTooltip,
        onMouseLeave: closeTooltip,
        onFocus: openTooltip,
        onBlur: closeTooltip,
        'aria-describedby': coords ? tooltipId : undefined,
      })}
      {coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform:
                coords.placement === 'top'
                  ? 'translate(-50%, -100%)'
                  : 'translate(-50%, 0)',
            }}
            className="z-[70] max-w-sm w-max px-3.5 py-2.5 rounded-lg bg-slate-900 text-white text-xs leading-relaxed shadow-lg shadow-slate-900/15 border border-slate-700/80 pointer-events-none"
          >
            <p className="whitespace-pre-line break-words">{content}</p>
            {hint && (
              <p className="mt-1.5 pt-1.5 border-t border-slate-700/70 text-[10px] font-semibold text-emerald-300">
                {hint}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
