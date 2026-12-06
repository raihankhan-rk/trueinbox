import disposableList from '../data/disposable.json'
import relayList from '../data/relay.json'
import allowlistList from '../data/allowlist.json'
import mxHostsList from '../data/mx-hosts.json'

export const disposableDomains: ReadonlySet<string> = new Set(disposableList.domains as string[])

export const allowlistDomains: ReadonlySet<string> = new Set(allowlistList.domains as string[])

export interface RelayEntry {
  domain: string
  provider: string
}

const relayEntries = relayList.domains as RelayEntry[]

export const relayByDomain: ReadonlyMap<string, string> = new Map(
  relayEntries.map((e) => [e.domain.toLowerCase(), e.provider]),
)

export const disposableMxHosts: ReadonlySet<string> = new Set(
  (mxHostsList.hosts as string[]).map((h) => h.toLowerCase()),
)

export function matchDomainSet(candidates: string[], set: ReadonlySet<string>): string | null {
  for (const c of candidates) {
    if (set.has(c)) return c
  }
  return null
}

/**
 * Allowlist match: exact/parent candidates, plus suffix entries such as
 * `edu` / `gov` / `mil` / `gov.uk` that should cover the whole zone.
 */
export function matchAllowlist(candidates: string[], domain: string): string | null {
  const exact = matchDomainSet(candidates, allowlistDomains)
  if (exact) return exact

  for (const entry of allowlistDomains) {
    if (domain === entry || domain.endsWith(`.${entry}`)) {
      return entry
    }
  }
  return null
}

export function matchRelay(candidates: string[]): { matched: string; provider: string } | null {
  for (const c of candidates) {
    const provider = relayByDomain.get(c)
    if (provider) return { matched: c, provider }
  }
  return null
}

export function matchMxHost(hosts: string[]): { mxHost: string; matched: string } | null {
  for (const host of hosts) {
    const normalized = host.replace(/\.$/, '').toLowerCase()
    if (!normalized) continue
    // Match exact host or parent labels against known disposable MX hosts.
    let current = normalized
    while (true) {
      if (disposableMxHosts.has(current)) {
        return { mxHost: normalized, matched: current }
      }
      const dot = current.indexOf('.')
      if (dot === -1) break
      current = current.slice(dot + 1)
    }
  }
  return null
}
