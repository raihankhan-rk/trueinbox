export interface ProviderAdapter {
  id: string
  /** Fetch currently advertised disposable domains from the provider. */
  fetchDomains(): Promise<string[]>
}

export function normalizeDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase()
  if (!d || d.startsWith('#') || d.startsWith('!')) return null
  if (!/^[a-z0-9.-]+$/.test(d)) return null
  if (d.startsWith('.') || d.endsWith('.') || d.includes('..')) return null
  return d
}
