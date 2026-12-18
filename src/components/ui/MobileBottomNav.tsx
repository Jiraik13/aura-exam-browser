import React, { useEffect, useRef, useState } from "react";

export type MobileBottomNavAccent = "indigo" | "emerald";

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

  /** Dipertahankan agar pemanggilan komponen lama tetap kompatibel. */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;

  /** Hide navigation, e.g. when exam runner is active. */
  hidden?: boolean;

  /** Accessible label for navigation landmark. */
  ariaLabel?: string;
}

const ACCENT_STYLES: Record<
  MobileBottomNavAccent,
  {
    activeText: string;
    activeIcon: string;
    indicator: string;
    badge: string;
  }
> = {
  indigo: {
    activeText: "text-indigo-700",
    activeIcon: "text-indigo-600",
    indicator: "bg-indigo-600",
    badge: "bg-indigo-600 text-white",
  },
  emerald: {
    activeText: "text-emerald-700",
    activeIcon: "text-emerald-600",
    indicator: "bg-emerald-600",
    badge: "bg-emerald-600 text-white",
  },
};

/**
 * Mobile Bottom Navigation
 *
 * Behavior:
 * - Always visible on mobile.
 * - Automatically hides when virtual keyboard opens.
 * - Automatically appears when keyboard closes.
 * - Supports indigo and emerald accents.
 * - Supports badges and active menu.
 * - Supports hidden mode for exam runner.
 */
export function MobileBottomNav({
  items,
  accent = "indigo",
  hidden = false,
  ariaLabel = "Navigasi utama mobile",
}: MobileBottomNavProps) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const navRef = useRef<HTMLElement>(null);

  // ==========================================
  // DETECT MOBILE VIRTUAL KEYBOARD
  // ==========================================
  useEffect(() => {
    const viewport = window.visualViewport;

    if (!viewport) return;

    let resizeFrame = 0;

    const checkKeyboard = () => {
      cancelAnimationFrame(resizeFrame);

      resizeFrame = requestAnimationFrame(() => {
        const heightDifference = window.innerHeight - viewport.height;

        // Ignore small viewport changes.
        const isOpen = heightDifference > 150;

        if (isOpen) {
          // Prevent focus from remaining inside hidden navigation.
          const activeElement = document.activeElement;

          if (
            activeElement &&
            navRef.current?.contains(activeElement) &&
            activeElement instanceof HTMLElement
          ) {
            activeElement.blur();
          }
        }

        setKeyboardOpen((previous) =>
          previous === isOpen ? previous : isOpen,
        );
      });
    };

    viewport.addEventListener("resize", checkKeyboard);
    viewport.addEventListener("scroll", checkKeyboard);

    window.addEventListener("resize", checkKeyboard);

    checkKeyboard();

    return () => {
      cancelAnimationFrame(resizeFrame);

      viewport.removeEventListener("resize", checkKeyboard);
      viewport.removeEventListener("scroll", checkKeyboard);

      window.removeEventListener("resize", checkKeyboard);
    };
  }, []);

  // ==========================================
  // HIDDEN STATE
  // ==========================================
  if (hidden || items.length === 0) {
    return null;
  }

  const styles = ACCENT_STYLES[accent];

  // ==========================================
  // RENDER
  // ==========================================
  return (
    <nav
      ref={navRef}
      aria-label={ariaLabel}
      aria-hidden={keyboardOpen ? true : undefined}
      inert={keyboardOpen}
      className={`
        md:hidden print:hidden
        fixed bottom-0 inset-x-0 z-30

        border-t border-slate-200
        bg-white/95 backdrop-blur-md

        shadow-[0_-4px_16px_rgba(15,23,42,0.06)]

        transition-all duration-300 ease-out
        motion-reduce:transition-none

        ${
          keyboardOpen
            ? "translate-y-full opacity-0 pointer-events-none"
            : "translate-y-0 opacity-100 pointer-events-auto"
        }
      `}
      style={{
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <div className="mx-auto max-w-lg px-2">
        <ul
          className="grid gap-1 min-h-[60px]"
          style={{
            gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
          }}
        >
          {items.map((item) => {
            const Icon = item.icon;
            const active = Boolean(item.active);

            return (
              <li key={item.id} className="min-w-0">
                <button
                  type="button"
                  onClick={item.onClick}
                  aria-label={item.ariaLabel ?? item.label}
                  aria-current={active ? "page" : undefined}
                  className={`
                    relative w-full min-h-[60px]
                    px-1.5 py-2

                    flex flex-col
                    items-center justify-center
                    gap-1 rounded-lg

                    transition-colors duration-200

                    focus-visible:outline-none
                    focus-visible:ring-2
                    focus-visible:ring-slate-900/20

                    ${
                      active
                        ? styles.activeText
                        : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
                    }
                  `}
                >
                  {/* ICON */}
                  <span className="relative inline-flex items-center justify-center">
                    <Icon
                      className={`
                        w-5 h-5 shrink-0
                        ${active ? styles.activeIcon : ""}
                      `}
                    />

                    {/* BADGE */}
                    {item.badge !== undefined &&
                      item.badge !== null &&
                      item.badge !== "" &&
                      item.badge !== 0 && (
                        <span
                          className={`
                            absolute -top-1.5 -right-2
                            min-w-[16px] h-4 px-1
                            rounded-full

                            text-[9px] font-bold
                            leading-4 text-center

                            ${styles.badge}
                          `}
                        >
                          {item.badge}
                        </span>
                      )}
                  </span>

                  {/* LABEL */}
                  <span
                    className={`
                      text-[10px] leading-tight
                      truncate max-w-full
                      ${active ? "font-semibold" : "font-medium"}
                    `}
                  >
                    {item.label}
                  </span>

                  {/* ACTIVE INDICATOR */}
                  <span
                    aria-hidden="true"
                    className={`
                      absolute top-1 left-1/2
                      -translate-x-1/2

                      h-1 w-8 rounded-full
                      transition-opacity duration-200

                      ${
                        active ? `${styles.indicator} opacity-100` : "opacity-0"
                      }
                    `}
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
