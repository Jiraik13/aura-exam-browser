const SCROLL_STORAGE_KEY = 'aura_scroll_positions_v1';
const memoryScrollMap = new Map<string, number>();

let storageHydrated = false;

function hydrateFromSession(): void {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = window.sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      for (const [key, val] of Object.entries(parsed)) {
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
          memoryScrollMap.set(key, val);
        }
      }
    }
  } catch {
    // Ignore storage access or malformed JSON errors
  }
}

function persistToSession(): void {
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, number> = {};
    memoryScrollMap.forEach((value, key) => {
      obj[key] = value;
    });
    window.sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveScrollPosition(key: string, y?: number): void {
  if (typeof window === 'undefined' || !key) return;
  hydrateFromSession();
  const scrollY = Math.max(0, Math.round(typeof y === 'number' ? y : window.scrollY));
  if (memoryScrollMap.get(key) === scrollY) return;
  memoryScrollMap.set(key, scrollY);
  persistToSession();
}

export function getSavedScrollPosition(key: string): number {
  if (!key) return 0;
  hydrateFromSession();
  return memoryScrollMap.get(key) ?? 0;
}

export function clearScrollPosition(key: string): void {
  if (!key) return;
  hydrateFromSession();
  if (memoryScrollMap.delete(key)) {
    persistToSession();
  }
}

export function clearAllScrollPositions(): void {
  memoryScrollMap.clear();
  storageHydrated = true;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(SCROLL_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

/**
 * Jumps window scroll position instantaneously without triggering CSS
 * `scroll-behavior: smooth`, preventing rubber-band flicker during page transitions.
 */
export function scrollWindowInstant(top: number): void {
  if (typeof window === 'undefined') return;
  const target = Math.max(0, Math.round(top));
  const root = document.documentElement;
  const prevBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  try {
    window.scrollTo({ top: target, left: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    window.scrollTo(0, target);
  } finally {
    if (prevBehavior) {
      root.style.scrollBehavior = prevBehavior;
    } else {
      root.style.removeProperty('scroll-behavior');
    }
  }
}
