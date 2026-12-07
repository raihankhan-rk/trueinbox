import disposableList from '../data/disposable.json'
import relayList from '../data/relay.json'
import allowlistList from '../data/allowlist.json'
import mxHostsList from '../data/mx-hosts.json'
import wildcardList from '../data/wildcard-disposable.json'
import typoList from '../data/typo-domains.json'
import infraList from '../data/infra.json'
import sharedMxList from '../data/shared-mx.json'
import relayMxList from '../data/relay-mx.json'
import sharedInfraList from '../data/shared-infrastructure.json'
import { isReservedIp } from './net/ip.js'

export const DATA_VERSION = `disposable@${(disposableList as { updatedAt?: string }).updatedAt ?? 'unknown'}+infra@${(infraList as { version?: number }).version ?? 0}`

export const disposableDomains: ReadonlySet<string> = new Set(disposableList.domains as string[])

export const allowlistDomains: ReadonlySet<string> = new Set(allowlistList.domains as string[])

/**
 * FreeDNS / free-subdomain parents that must never parent-match as disposable.
 * Specific burner children may still be listed exactly.
 */
export const sharedInfrastructureParents: ReadonlySet<string> = new Set(
  ((sharedInfraList as { domains?: string[] }).domains ?? []).map((d) => d.toLowerCase()),
)

/**
 * Disposable parents known to mint mailbox subdomains. Kept for documentation /
 * preferential matching; parent walk also matches any disposable parent that is
 * not a shared-infrastructure parent (0.1.0 behaviour restored in 0.3.1).
 */
export const wildcardDisposableParents: ReadonlySet<string> = new Set(
  (wildcardList.domains as string[]).map((d) => d.toLowerCase()),
)

export interface TypoEntry {
  domain: string
  suggests?: string
}

const typoEntries = (typoList.domains as TypoEntry[]).map((e) => ({
  domain: e.domain.toLowerCase(),
  suggests: e.suggests?.toLowerCase(),
}))

export const typoDomains: ReadonlyMap<string, string | undefined> = new Map(
  typoEntries.map((e) => [e.domain, e.suggests]),
)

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

/* ---- relay MX infrastructure -------------------------------------------- */

const relayMxByHost = new Map<string, string>()
for (const entry of (relayMxList as { hosts: Array<{ host: string; provider: string }> }).hosts) {
  relayMxByHost.set(entry.host.toLowerCase(), entry.provider)
}

export function matchRelayMx(hosts: string[]): { matched: string; provider: string } | null {
  for (const host of hosts) {
    const normalized = host.replace(/\.$/, '').toLowerCase()
    let current = normalized
    while (true) {
      const provider = relayMxByHost.get(current)
      if (provider) return { matched: current, provider }
      const dot = current.indexOf('.')
      if (dot === -1) break
      current = current.slice(dot + 1)
    }
  }
  return null
}

/* ---- infra fingerprint --------------------------------------------------- */

export interface InfraCluster {
  id: string
  hosts: string[]
  suffixes: string[]
  ips: string[]
  seen: number
  reviewed: boolean
  /** True when the host/IP is essentially exclusive to listed burners. */
  exclusive?: boolean
}

interface InfraFile {
  version: number
  clusters: InfraCluster[]
}

const infra = infraList as InfraFile

const infraHostIndex = new Map<string, InfraCluster>()
const infraIpIndex = new Map<string, InfraCluster>()

for (const cluster of infra.clusters ?? []) {
  for (const h of cluster.hosts) infraHostIndex.set(h.toLowerCase(), cluster)
  for (const s of cluster.suffixes ?? []) infraHostIndex.set(s.toLowerCase(), cluster)
  for (const ip of cluster.ips ?? []) {
    if (!isReservedIp(ip)) infraIpIndex.set(ip, cluster)
  }
}

/* ---- shared MX exclusion ------------------------------------------------- */

const sharedHosts = new Set(
  ((sharedMxList as { hosts?: string[] }).hosts ?? []).map((h) => h.toLowerCase()),
)
const sharedSuffixes = ((sharedMxList as { hostSuffixes?: string[] }).hostSuffixes ?? []).map((s) =>
  s.toLowerCase(),
)
const sharedIps = new Set((sharedMxList as { ips?: string[] }).ips ?? [])

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!
}

function ipInCidr(ip: string, cidr: string): boolean {
  const [base, bitsStr] = cidr.split('/')
  const bits = Number(bitsStr)
  const ipInt = ipv4ToInt(ip)
  const baseInt = base ? ipv4ToInt(base) : null
  if (ipInt === null || baseInt === null || !Number.isFinite(bits)) return false
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0
  return (ipInt & mask) === (baseInt & mask)
}

const sharedCidrs = (sharedMxList as { ipCidrs?: string[] }).ipCidrs ?? []

export function isSharedMx(host: string): boolean {
  const h = host.replace(/\.$/, '').toLowerCase()
  if (sharedHosts.has(h)) return true
  for (const s of sharedSuffixes) {
    if (h === s || h.endsWith(`.${s}`)) return true
  }
  return false
}

export function isSharedIp(ip: string): boolean {
  if (isReservedIp(ip)) return true
  if (sharedIps.has(ip)) return true
  for (const cidr of sharedCidrs) {
    if (ipInCidr(ip, cidr)) return true
  }
  return false
}

export { isReservedIp }

export function matchDomainSet(candidates: string[], set: ReadonlySet<string>): string | null {
  for (const c of candidates) {
    if (set.has(c)) return c
  }
  return null
}

/**
 * Disposable match: exact hostname, then parent / registrable walk against the
 * static list (0.1.0 behaviour). Shared-infrastructure parents never match so
 * free-subdomain children stay unflagged unless listed exactly. Allowlist is
 * checked earlier in the pipeline and always wins.
 */
export function matchDisposable(domain: string, candidates: string[]): string | null {
  const host = domain.toLowerCase()
  if (disposableDomains.has(host)) return host

  for (const c of candidates) {
    if (c === host) continue
    if (sharedInfrastructureParents.has(c)) continue
    if (disposableDomains.has(c)) return c
  }
  return null
}

export function matchTypo(domain: string, candidates: string[]): TypoEntry | null {
  for (const c of candidates) {
    if (typoDomains.has(c)) {
      const suggests = typoDomains.get(c)
      return suggests ? { domain: c, suggests } : { domain: c }
    }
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

/** Legacy curated mx-hosts.json match (0.2.0 behaviour). */
export function matchLegacyMxHost(hosts: string[]): { mxHost: string; matched: string } | null {
  for (const host of hosts) {
    const normalized = host.replace(/\.$/, '').toLowerCase()
    if (!normalized || isSharedMx(normalized)) continue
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

/** @deprecated Use matchLegacyMxHost; kept for older tests. */
export function matchMxHost(hosts: string[]): { mxHost: string; matched: string } | null {
  return matchLegacyMxHost(hosts)
}

export function matchInfraMx(hosts: string[]): {
  mxHost: string
  matched: string
  cluster: string
  seen: number
  exclusive: boolean
} | null {
  for (const host of hosts) {
    const normalized = host.replace(/\.$/, '').toLowerCase()
    if (!normalized || isSharedMx(normalized)) continue
    let current = normalized
    while (true) {
      const cluster = infraHostIndex.get(current)
      if (cluster && cluster.reviewed && cluster.seen >= 3) {
        return {
          mxHost: normalized,
          matched: current,
          cluster: cluster.id,
          seen: cluster.seen,
          exclusive: cluster.exclusive !== false,
        }
      }
      const dot = current.indexOf('.')
      if (dot === -1) break
      current = current.slice(dot + 1)
    }
  }
  return null
}

export function matchInfraIp(ip: string): {
  matched: string
  cluster: string
  seen: number
  reviewed: boolean
  exclusive: boolean
} | null {
  if (isReservedIp(ip) || isSharedIp(ip)) return null
  const cluster = infraIpIndex.get(ip)
  if (!cluster || cluster.seen < 3) return null
  return {
    matched: ip,
    cluster: cluster.id,
    seen: cluster.seen,
    reviewed: cluster.reviewed,
    exclusive: cluster.exclusive !== false,
  }
}
