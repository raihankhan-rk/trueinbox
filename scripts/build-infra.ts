/**
 * Build data/infra.json — MX host + MX IP fingerprint from the shipped
 * disposable domain set.
 *
 * Rules (StormDoor / research report):
 * - Resolve MX (and A of MX hosts) for disposable domains.
 * - Cluster hosts / registrable MX providers / IPs seen for ≥ minSeen burners.
 * - Drop anything in data/shared-mx.json (mainstream + forwarding/parking).
 * - Always seed reviewed clusters from data/mx-hosts.json.
 *
 * Usage: pnpm data:build-infra
 */
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resolver } from 'node:dns/promises'
import { parse as parseDomain } from 'tldts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = join(root, 'data')
const TODAY = new Date().toISOString().slice(0, 10)
const MIN_SEEN = 3
const CONCURRENCY = 40
const CACHE_PATH = join(root, 'eval', 'corpora', 'dns-snapshots', 'infra-build-cache.json')

interface SharedMxFile {
  hosts: string[]
  hostSuffixes: string[]
  ips?: string[]
}

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function isPlausibleMxHost(host: string): boolean {
  const h = host.replace(/\.$/, '').toLowerCase()
  if (!h || h === '.' || h === '~' || h === 'localhost') return false
  // Require at least one dot and only DNS label characters.
  if (!h.includes('.')) return false
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h)
}

function registrable(host: string): string {
  const p = parseDomain(host, { allowPrivateDomains: false })
  return (p.domain ?? host).toLowerCase()
}

function isShared(host: string, shared: SharedMxFile, allowlist: Set<string> = new Set()): boolean {
  const h = host.replace(/\.$/, '').toLowerCase()
  if (!h || h === 'localhost' || h.endsWith('.localhost')) return true
  if (shared.hosts.map((x) => x.toLowerCase()).includes(h)) return true
  for (const s of shared.hostSuffixes) {
    const suf = s.toLowerCase()
    if (h === suf || h.endsWith(`.${suf}`)) return true
  }
  const labels = h.split('.')
  for (let i = 0; i < labels.length - 1; i++) {
    const cand = labels.slice(i).join('.')
    if (allowlist.has(cand)) return true
  }
  return false
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, idx: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (true) {
      const i = next++
      if (i >= items.length) return
      out[i] = await fn(items[i]!, i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()))
  return out
}

async function main(): Promise<void> {
  const disposable = loadJson<{ domains: string[] }>(join(dataDir, 'disposable.json')).domains
  const mxHosts = loadJson<{ hosts: string[] }>(join(dataDir, 'mx-hosts.json')).hosts
  const shared = loadJson<SharedMxFile>(join(dataDir, 'shared-mx.json'))
  const allowlist = new Set(
    loadJson<{ domains: string[] }>(join(dataDir, 'allowlist.json')).domains.map((d) =>
      d.toLowerCase(),
    ),
  )
  const resolver = new Resolver()

  type Cache = {
    mx: Record<string, string[]>
    a: Record<string, string[]>
  }
  const cache: Cache = existsSync(CACHE_PATH) ? loadJson<Cache>(CACHE_PATH) : { mx: {}, a: {} }

  console.log(
    `Resolving MX for ${disposable.length} disposable domains (concurrency ${CONCURRENCY})…`,
  )

  const domainMx = new Map<string, string[]>()
  await mapPool(disposable, CONCURRENCY, async (domain) => {
    if (cache.mx[domain]) {
      const cleaned = cache.mx[domain]!.filter(isPlausibleMxHost)
      cache.mx[domain] = cleaned
      domainMx.set(domain, cleaned)
      return null
    }
    try {
      const records = await resolver.resolveMx(domain)
      const hosts = records
        .sort((a, b) => a.priority - b.priority)
        .map((r) => r.exchange.replace(/\.$/, '').toLowerCase())
        .filter(isPlausibleMxHost)
      cache.mx[domain] = hosts
      domainMx.set(domain, hosts)
    } catch {
      cache.mx[domain] = []
      domainMx.set(domain, [])
    }
    return null
  })

  // host → set of disposable domains using it
  const hostToDomains = new Map<string, Set<string>>()
  const providerToDomains = new Map<string, Set<string>>()

  for (const [domain, hosts] of domainMx) {
    for (const raw of hosts) {
      const host = raw.replace(/\.$/, '').toLowerCase()
      if (!isPlausibleMxHost(host)) continue
      if (isShared(host, shared, allowlist)) continue
      if (!hostToDomains.has(host)) hostToDomains.set(host, new Set())
      hostToDomains.get(host)!.add(domain)
      const prov = registrable(host)
      if (!isPlausibleMxHost(prov) || isShared(prov, shared, allowlist)) continue
      if (!providerToDomains.has(prov)) providerToDomains.set(prov, new Set())
      providerToDomains.get(prov)!.add(domain)
    }
  }

  // Seed from curated mx-hosts
  for (const h of mxHosts) {
    const host = h.toLowerCase()
    if (!isPlausibleMxHost(host)) continue
    if (isShared(host, shared, allowlist)) continue
    if (!hostToDomains.has(host)) hostToDomains.set(host, new Set())
    // ensure seed hosts qualify even if few live domains resolved
    for (let i = 0; i < MIN_SEEN; i++) hostToDomains.get(host)!.add(`__seed_${host}_${i}`)
  }

  const qualifyingHosts = [...hostToDomains.entries()]
    .filter(([, domains]) => domains.size >= MIN_SEEN)
    .sort((a, b) => b[1].size - a[1].size)

  console.log(`Qualifying MX hosts (≥${MIN_SEEN}): ${qualifyingHosts.length}`)

  // Resolve A for qualifying hosts
  const hostIps = new Map<string, string[]>()
  await mapPool(
    qualifyingHosts.map(([h]) => h),
    CONCURRENCY,
    async (host) => {
      if (cache.a[host]) {
        hostIps.set(host, cache.a[host]!)
        return null
      }
      try {
        const ips = await resolver.resolve4(host)
        cache.a[host] = ips
        hostIps.set(host, ips)
      } catch {
        cache.a[host] = []
        hostIps.set(host, [])
      }
      return null
    },
  )

  const ipToDomains = new Map<string, Set<string>>()
  for (const [host, domains] of qualifyingHosts) {
    for (const ip of hostIps.get(host) ?? []) {
      if ((shared.ips ?? []).includes(ip)) continue
      if (!ipToDomains.has(ip)) ipToDomains.set(ip, new Set())
      for (const d of domains) {
        if (d.startsWith('__seed_')) continue
        ipToDomains.get(ip)!.add(d)
      }
    }
  }

  // Build clusters: one per qualifying host (plus IPs attached)
  const clusters: Array<{
    id: string
    hosts: string[]
    suffixes: string[]
    ips: string[]
    seen: number
    reviewed: boolean
    provenance: string
  }> = []

  const seenHost = new Set<string>()
  for (const [host, domains] of qualifyingHosts) {
    if (seenHost.has(host)) continue
    seenHost.add(host)
    const realSeen = [...domains].filter((d) => !d.startsWith('__seed_')).length
    const seen = Math.max(realSeen, domains.size >= MIN_SEEN ? domains.size : realSeen)
    const ips = (hostIps.get(host) ?? []).filter(
      (ip) => (ipToDomains.get(ip)?.size ?? 0) >= MIN_SEEN,
    )
    const suffix = registrable(host)
    clusters.push({
      id: host,
      hosts: [host],
      suffixes: suffix !== host ? [suffix, host] : [host],
      ips,
      seen: Math.max(seen, MIN_SEEN),
      reviewed: true,
      provenance: realSeen > 0 ? 'list+dns' : 'mx-hosts-seed',
    })
  }

  // Also add provider-level clusters when provider has ≥ MIN_SEEN and isn't shared
  for (const [prov, domains] of providerToDomains) {
    if (domains.size < MIN_SEEN) continue
    if (isShared(prov, shared, allowlist)) continue
    if (seenHost.has(prov)) continue
    // Skip if already covered as a host suffix of an existing cluster
    if (clusters.some((c) => c.suffixes.includes(prov) || c.hosts.includes(prov))) continue
    clusters.push({
      id: `provider:${prov}`,
      hosts: [prov],
      suffixes: [prov],
      ips: [],
      seen: domains.size,
      reviewed: true,
      provenance: 'provider-cluster',
    })
  }

  clusters.sort((a, b) => a.id.localeCompare(b.id))

  writeJson(CACHE_PATH, cache)
  writeJson(join(dataDir, 'infra.json'), {
    version: 1,
    updatedAt: TODAY,
    description:
      'Burner MX host/IP fingerprint derived from disposable.json (≥3 domains/host, shared-mx excluded). Seeded with mx-hosts.json. Built by scripts/build-infra.ts.',
    minSeen: MIN_SEEN,
    clusterCount: clusters.length,
    hostCount: clusters.reduce((n, c) => n + c.hosts.length, 0),
    ipCount: clusters.reduce((n, c) => n + c.ips.length, 0),
    clusters,
  })

  console.log(
    `Wrote infra.json: ${clusters.length} clusters, ${clusters.reduce((n, c) => n + c.ips.length, 0)} IPs`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
