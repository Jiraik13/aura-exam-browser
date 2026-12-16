/**
 * Synchronizes active view/tab state with the browser URL query string using
 * `window.history.replaceState` so refreshing the browser keeps the exact URL
 * and active page without full-page navigation, history pollution, or extra tabs.
 */

export const URL_VIEW_PARAM_KEYS = [
  'tab',
  'filter',
  'exam',
  'qb',
  'user',
  'monitor',
  'role',
  'view',
  'attempt',
] as const;

export type UrlViewParamKey = (typeof URL_VIEW_PARAM_KEYS)[number];

export function getUrlSearchParam(key: UrlViewParamKey): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const val = params.get(key);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function syncUrlViewParams(
  nextValues: Partial<Record<UrlViewParamKey, string | null | undefined>>,
  managedKeys: readonly UrlViewParamKey[] = URL_VIEW_PARAM_KEYS,
): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const params = new URLSearchParams(window.location.search);
    for (const key of managedKeys) {
      if (Object.prototype.hasOwnProperty.call(nextValues, key)) {
        const val = nextValues[key];
        if (val && val.trim().length > 0) {
          params.set(key, val.trim());
        } else {
          params.delete(key);
        }
      } else {
        params.delete(key);
      }
    }
    const qs = params.toString();
    const targetUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (targetUrl !== currentUrl) {
      window.history.replaceState(window.history.state, '', targetUrl);
    }
  } catch {
    // Ignore history API errors in restricted environments
  }
}

export function clearUrlViewParams(): void {
  syncUrlViewParams({}, URL_VIEW_PARAM_KEYS);
}
