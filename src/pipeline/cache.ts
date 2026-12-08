import type { CacheStore } from '../types.js'

interface Entry {
  value: unknown
  expiresAt: number
}

/**
 * Tiny in-memory TTL LRU used as the default DNS cache.
 * A process-wide singleton is shared across `check()` calls so cold DoH
 * tails improve without callers threading a cache.
 */
export class MemoryTtlCache implements CacheStore {
  private readonly map = new Map<string, Entry>()
  constructor(
    private readonly maxEntries = 4096,
    private readonly defaultTtlMs = 60_000,
  ) {}

  get(key: string): unknown | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (Date.now() > hit.expiresAt) {
      this.map.delete(key)
      return undefined
    }
    this.map.delete(key)
    this.map.set(key, hit)
    return hit.value
  }

  set(key: string, value: unknown, ttlMs = this.defaultTtlMs): void {
    if (this.map.has(key)) this.map.delete(key)
    this.map.set(key, { value, expiresAt: Date.now() + Math.max(0, ttlMs) })
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }

  clear(): void {
    this.map.clear()
  }
}

/** Module-level DNS cache shared across check() calls in this isolate. */
const processDnsCache = new MemoryTtlCache(4096)

export function createMemoryCache(maxEntries = 4096): MemoryTtlCache {
  return new MemoryTtlCache(maxEntries)
}

/** Default cache for `check()` when the caller does not inject one. */
export function getProcessDnsCache(): MemoryTtlCache {
  return processDnsCache
}
