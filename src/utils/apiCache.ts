interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

export function getCachedEntry<T>(key: string): T | undefined {
  const entry = memoryCache.get(key);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    memoryCache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function setCachedEntry<T>(key: string, value: T, ttlMs: number): T {
  if (ttlMs > 0) {
    memoryCache.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }
  return value;
}

export function invalidateApiCache(key: string): void {
  memoryCache.delete(key);
}

export function invalidateApiCachePrefix(prefix: string): void {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}

export function clearAllApiCache(): void {
  memoryCache.clear();
  inFlightRequests.clear();
}

/**
 * Deduplicates concurrent identical async calls and optionally caches successful results.
 */
export async function cachedRequest<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: {
    ttlMs?: number;
    force?: boolean;
    shouldCache?: (value: T) => boolean;
  },
): Promise<T> {
  const ttlMs = options?.ttlMs ?? 0;
  const force = options?.force ?? false;

  if (!force && ttlMs > 0) {
    const hit = getCachedEntry<T>(key);
    if (hit !== undefined) {
      return hit;
    }
  }

  const existingInFlight = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    try {
      const result = await fetcher();
      const allowCache = options?.shouldCache ? options.shouldCache(result) : true;
      if (ttlMs > 0 && allowCache) {
        setCachedEntry(key, result, ttlMs);
      }
      return result;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  return promise;
}
