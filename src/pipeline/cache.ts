import type { CacheStore } from '../types.js'

interface Entry {
  value: unknown
  expiresAt: number
}

/**
 * Tiny in-memory TTL LRU used as the default per-process DNS cache.
 * Not shared across isolates; inject a custom CacheStore for that.
 */
export class MemoryTtlCache implements CacheStore {
  private readonly map = new Map<string, Entry>()
  constructor(
    private readonly maxEntries = 2048,
    private readonly defaultTtlMs = 60_000,
  ) {}

  get(key: string): unknown | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (Date.now() > hit.expiresAt) {
      this.map.delete(key)
      return undefined
    }
    // refresh LRU order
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
}

export function createMemoryCache(maxEntries = 2048): MemoryTtlCache {
  return new MemoryTtlCache(maxEntries)
}
