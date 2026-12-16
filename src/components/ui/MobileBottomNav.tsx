import React, { useCallback, useEffect, useRef, useState } from 'react';

export type MobileBottomNavAccent = 'indigo' | 'emerald';

export interface MobileBottomNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active?: boolean;
  onClick: () => void;
  badge?: number | string;
  ariaLabel?: string;
}

interface MobileBottomNavProps {
  items: MobileBottomNavItem[];
  accent?: MobileBottomNavAccent;
  /** Scroll container to observe (e.g. AppSidebarLayout main). Falls back to window. */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  /** Hide the nav (e.g. when exam runner is active). */
  hidden?: boolean;
  /** Accessible label for the nav landmark. */
  ariaLabel?: string;
}

const ACCENT_STYLES: Record<
  MobileBottomNavAccent,
  { activeText: string; activeIcon: string; indicator: string; badge: string }
> = {
  indigo: {
    activeText: 'text-indigo-700',
    activeIcon: 'text-indigo-600',
    indicator: 'bg-indigo-600',
    badge: 'bg-indigo-600 text-white',
  },
  emerald: {
    activeText: 'text-emerald-700',
    activeIcon: 'text-emerald-600',
    indicator: 'bg-emerald-600',
    badge: 'bg-emerald-600 text-white',
  },
};

/**
 * Mobile-only bottom navigation bar (< lg). Auto-hides after user stops scrolling.
 */
export function MobileBottomNav({
  items,
  accent = 'indigo',
  scrollContainerRef,
  hidden = false,
  ariaLabel = 'Navigasi utama mobile',
}: MobileBottomNavProps) {
  const [visible, setVisible] = useState(true);
  const hideTimerRef = useRef<number | null>(null);
  const isInteractingRef = useRef(false);
  const lastScrollTopRef = useRef(0);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const getScrollTop = useCallback(() => {
    const el = scrollContainerRef?.current;
    if (el) return el.scrollTop;
    return window.scrollY || document.documentElement.scrollTop || 0;
  }, [scrollContainerRef]);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      if (isInteractingRef.current) return;
      if (getScrollTop() <= 10) {
        setVisible(true);
        return;
      }
      setVisible(false);
    }, 1700);
  }, [clearHideTimer, getScrollTop]);

  const showNav = useCallback(() => {
    setVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  useEffect(() => {
    if (hidden) return undefined;
    const el = scrollContainerRef?.current;
    const target: HTMLElement | Window = el ?? window;

    const onScroll = () => {
      const currentTop = getScrollTop();
      // Always show near top
      if (currentTop <= 10) {
        setVisible(true);
        clearHideTimer();
        lastScrollTopRef.current = currentTop;
        return;
      }
      // Show while scrolling
      if (currentTop !== lastScrollTopRef.current) {
        setVisible(true);
        scheduleHide();
      }
      lastScrollTopRef.current = currentTop;
    };

    // Initialize state based on current position
    onScroll();

    target.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      target.removeEventListener('scroll', onScroll as EventListener);
      clearHideTimer();
    };
  }, [hidden, scrollContainerRef, getScrollTop, scheduleHide, clearHideTimer]);

  // When hidden prop toggles off, reset visibility
  useEffect(() => {
    if (!hidden) {
      setVisible(getScrollTop() <= 10 ? true : true);
      scheduleHide();
    }
    return undefined;
  }, [hidden, getScrollTop, scheduleHide]);

  const handlePointerEnter = () => {
    isInteractingRef.current = true;
    clearHideTimer();
    setVisible(true);
  };

  const handlePointerLeave = () => {
    isInteractingRef.current = false;
    scheduleHide();
  };

  const handleTouchStart = () => {
    isInteractingRef.current = true;
    clearHideTimer();
    setVisible(true);
  };

  const handleTouchEnd = () => {
    // Small delay so tap/click completes before we allow hide
    window.setTimeout(() => {
      isInteractingRef.current = false;
      scheduleHide();
    }, 120);
  };

  if (hidden || items.length === 0) return null;

  const styles = ACCENT_STYLES[accent];
  const isVisible = visible || getScrollTop() <= 10;

  return (
    <nav
      aria-label={ariaLabel}
      className={`md:hidden print:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_-4px_16px_rgba(15,23,42,0.06)] transition-all duration-300 ease-out motion-reduce:transition-none ${
        isVisible
          ? 'translate-y-0 opacity-100'
          : 'translate-y-full opacity-0 pointer-events-none'
      }`}
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onFocusCapture={() => {
        isInteractingRef.current = true;
        clearHideTimer();
        setVisible(true);
      }}
      onBlurCapture={(e) => {
        const next = e.relatedTarget as Node | null;
        if (next && e.currentTarget.contains(next)) return;
        isInteractingRef.current = false;
        scheduleHide();
      }}
    >
      <div className="mx-auto max-w-lg px-2">
        <ul className={`grid gap-1 min-h-[60px]`} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((item) => {
            const Icon = item.icon;
            const active = Boolean(item.active);
            return (
              <li key={item.id} className="min-w-0">
                <button
                  type="button"
                  onClick={item.onClick}
                  aria-label={item.ariaLabel ?? item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`relative w-full min-h-[60px] px-1.5 py-2 flex flex-col items-center justify-center gap-1 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${
                    active ? styles.activeText : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className={`w-5 h-5 shrink-0 ${active ? styles.activeIcon : ''}`} />
                    {item.badge !== undefined && item.badge !== null && item.badge !== '' && item.badge !== 0 && (
                      <span className={`absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold leading-4 text-center ${styles.badge}`}>
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className={`text-[10px] leading-tight font-semibold truncate max-w-full ${active ? '' : 'font-medium'}`}>
                    {item.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`absolute top-1 left-1/2 -translate-x-1/2 h-1 w-8 rounded-full transition-opacity ${active ? `${styles.indicator} opacity-100` : 'opacity-0'}`}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
