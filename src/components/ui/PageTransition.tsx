import React, { useEffect, useLayoutEffect, useRef } from "react";
import {
  getSavedScrollPosition,
  saveScrollPosition,
  scrollWindowInstant,
} from "../../utils/scrollRestoration";

interface PageTransitionProps {
  /** Unique identifier for the view/tab being animated */
  transitionKey: string;
  /** Optional key used for scroll persistence (defaults to transitionKey) */
  scrollKey?: string;
  /** Whether returning to this scrollKey should restore its previous scroll position (default true) */
  restoreScroll?: boolean;
  /** Whether to restore scroll position on initial component mount (default false) */
  restoreOnMount?: boolean;
  /** Set true when rendered inside an independent <main overflow-y-auto> shell that manages scroll-to-top */
  managedScroll?: boolean;
  /** Set true on root app shell wrapper to avoid creating a transform containing block */
  rootShell?: boolean;
  /** Optional className applied to the animated wrapper */
  className?: string;
  children: React.ReactNode;
}

/**
 * Lightweight, GPU-composited enter fade + max 4px vertical slide page transition
 * (`motion-safe:animate-fadeIn`, 180ms ease-out). Skips animation on initial mount
 * so page reloads render immediately without background flash.
 */
export function PageTransition({
  transitionKey,
  scrollKey,
  restoreScroll = true,
  restoreOnMount = false,
  managedScroll = false,
  rootShell = false,
  className,
  children,
}: PageTransitionProps) {
  const effectiveScrollKey = scrollKey ?? transitionKey;

  const activeScrollKeyRef = useRef(effectiveScrollKey);
  const prevTransitionKeyRef = useRef(transitionKey);
  const prevScrollKeyRef = useRef(effectiveScrollKey);
  const userScrolledRecentlyRef = useRef(false);
  const hasMountedRef = useRef(false);
  const initialTransitionKeyRef = useRef(transitionKey);

  // Track active scroll position continuously only when window scroll is used
  useEffect(() => {
    if (managedScroll) return undefined;
    activeScrollKeyRef.current = effectiveScrollKey;
    let rafId = 0;

    const onScroll = () => {
      userScrolledRecentlyRef.current = true;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        saveScrollPosition(activeScrollKeyRef.current);
      });
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      saveScrollPosition(activeScrollKeyRef.current);
    };
  }, [effectiveScrollKey, managedScroll]);

  // Synchronously save outgoing scroll & restore incoming scroll before paint when window scroll is used
  useLayoutEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (managedScroll || !restoreOnMount) return undefined;
      const savedY = getSavedScrollPosition(effectiveScrollKey);
      if (savedY > 0) {
        scrollWindowInstant(savedY);
        const raf = window.requestAnimationFrame(() => {
          if (Math.abs(window.scrollY - savedY) > 4) {
            scrollWindowInstant(savedY);
          }
        });
        return () => window.cancelAnimationFrame(raf);
      }
      return undefined;
    }

    if (managedScroll) return undefined;

    if (prevTransitionKeyRef.current !== transitionKey) {
      saveScrollPosition(prevScrollKeyRef.current);
      prevTransitionKeyRef.current = transitionKey;
      prevScrollKeyRef.current = effectiveScrollKey;
      userScrolledRecentlyRef.current = false;

      const targetY = restoreScroll
        ? getSavedScrollPosition(effectiveScrollKey)
        : 0;
      scrollWindowInstant(targetY);

      if (targetY > 0) {
        const raf = window.requestAnimationFrame(() => {
          if (
            !userScrolledRecentlyRef.current &&
            Math.abs(window.scrollY - targetY) > 4
          ) {
            scrollWindowInstant(targetY);
          }
        });
        return () => window.cancelAnimationFrame(raf);
      }
    }
    return undefined;
  }, [
    transitionKey,
    effectiveScrollKey,
    restoreScroll,
    restoreOnMount,
    managedScroll,
  ]);

  const shouldAnimate =
    hasMountedRef.current && transitionKey !== initialTransitionKeyRef.current;
  const animClass = shouldAnimate
    ? rootShell
      ? "motion-safe:animate-fadeOnly"
      : "motion-safe:animate-fadeIn"
    : "";

  return (
    <div
      key={transitionKey}
      className={
        className
          ? `w-full max-w-full min-w-0 ${animClass ? `${animClass} ` : ""}${className}`
          : `w-full max-w-full min-w-0${animClass ? ` ${animClass}` : ""}`
      }
    >
      {children}
    </div>
  );
}
