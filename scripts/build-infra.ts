/**
 * Build data/infra.json — MX host + MX IP fingerprint from the shipped
 * disposable domain set.
 *
 * Rules (0.3.1):
 * - Resolve MX (and A of MX hosts) for disposable domains.
 * - Cluster hosts / IPs seen for ≥ minSeen burners.
 * - Drop anything in data/shared-mx.json (mainstream + forwarding/parking/hosting).
 * - Drop reserved / loopback / private IPs structurally.
 * - Exclusivity: a host/IP is exclusive only if it does not appear as MX for any
 *   domain in the pinned legit DNS snapshot (eval/corpora/dns-snapshots/legit-mx.json).
 *   Non-exclusive clusters are omitted from the shipped fingerprint (too FP-prone).
 * - Always seed reviewed exclusive clusters from data/mx-hosts.json.
 *
 * Usage: pnpm data:build-infra
 */
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resolver } from 'node:dns/promises'
import { parse as parseDomain } from 'tldts'
import { isReservedIp } from '../src/net/ip.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = join(root, 'data')
const TODAY = new Date().toISOString().slice(0, 10)
const MIN_SEEN = 3
const CONCURRENCY = 40
const CACHE_PATH = join(root, 'eval', 'corpora', 'dns-snapshots', 'infra-build-cache.json')
const LEGIT_MX_PATH = join(root, 'eval', 'corpora', 'dns-snapshots', 'legit-mx.json')

interface SharedMxFile {
  hosts: string[]
  hostSuffixes: string[]
  ips?: string[]
}

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function writeJson(path: string, value: unknown, pretty = false): void {
  mkdirSync(dirname(path), { recursive: true })
  const body = pretty ? `${JSON.stringify(value, null, 2)}\n` : `${JSON.stringify(value)}\n`
  writeFileSync(path, body, 'utf8')
}

function isPlausibleMxHost(host: string): boolean {
  const h = host.replace(/\.$/, '').toLowerCase()
  if (!h || h === '.' || h === '~' || h === 'localhost') return false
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

function hostKeys(host: string): string[] {
  const h = host.replace(/\.$/, '').toLowerCase()
  const keys = [h]
  let current = h
  while (true) {
    const dot = current.indexOf('.')
    if (dot === -1) break
    current = current.slice(dot + 1)
    keys.push(current)
  }
  return keys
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

  // Legit MX hosts from pinned snapshot — any overlap ⇒ non-exclusive.
  const legitHostHits = new Map<string, number>()
  if (existsSync(LEGIT_MX_PATH)) {
    const snap = loadJson<{ domains: Array<{ domain: string; mxHosts: string[] }> }>(LEGIT_MX_PATH)
    for (const entry of snap.domains) {
      for (const host of entry.mxHosts) {
        for (const key of hostKeys(host)) {
          legitHostHits.set(key, (legitHostHits.get(key) ?? 0) + 1)
        }
      }
    }
  }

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

  const hostToDomains = new Map<string, Set<string>>()

  for (const [domain, hosts] of domainMx) {
    for (const raw of hosts) {
      const host = raw.replace(/\.$/, '').toLowerCase()
      if (!isPlausibleMxHost(host)) continue
      if (isShared(host, shared, allowlist)) continue
      if (!hostToDomains.has(host)) hostToDomains.set(host, new Set())
      hostToDomains.get(host)!.add(domain)
    }
  }

  for (const h of mxHosts) {
    const host = h.toLowerCase()
    if (!isPlausibleMxHost(host)) continue
    if (isShared(host, shared, allowlist)) continue
    if (!hostToDomains.has(host)) hostToDomains.set(host, new Set())
    for (let i = 0; i < MIN_SEEN; i++) hostToDomains.get(host)!.add(`__seed_${host}_${i}`)
  }

  const qualifyingHosts = [...hostToDomains.entries()]
    .filter(([, domains]) => domains.size >= MIN_SEEN)
    .sort((a, b) => b[1].size - a[1].size)

  console.log(`Qualifying MX hosts (≥${MIN_SEEN}): ${qualifyingHosts.length}`)

  const hostIps = new Map<string, string[]>()
  await mapPool(
    qualifyingHosts.map(([h]) => h),
    CONCURRENCY,
    async (host) => {
      if (cache.a[host]) {
        hostIps.set(
          host,
          cache.a[host]!.filter((ip) => !isReservedIp(ip)),
        )
        return null
      }
      try {
        const ips = (await resolver.resolve4(host)).filter((ip) => !isReservedIp(ip))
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
      if (isReservedIp(ip)) continue
      if ((shared.ips ?? []).includes(ip)) continue
      if (!ipToDomains.has(ip)) ipToDomains.set(ip, new Set())
      for (const d of domains) {
        if (d.startsWith('__seed_')) continue
        ipToDomains.get(ip)!.add(d)
      }
    }
  }

  const clusters: Array<{
    id: string
    hosts: string[]
    suffixes: string[]
    ips: string[]
    seen: number
    reviewed: boolean
    exclusive: boolean
    provenance: string
  }> = []

  const seenHost = new Set<string>()
  let droppedNonExclusive = 0
  for (const [host, domains] of qualifyingHosts) {
    if (seenHost.has(host)) continue
    seenHost.add(host)
    const realSeen = [...domains].filter((d) => !d.startsWith('__seed_')).length
    const seen = Math.max(realSeen, domains.size >= MIN_SEEN ? domains.size : realSeen)

    // Exclusivity: no legit snapshot domain uses this host or its parent suffixes.
    let legitHits = 0
    for (const key of hostKeys(host)) {
      legitHits += legitHostHits.get(key) ?? 0
    }
    const exclusive = legitHits === 0
    if (!exclusive) {
      droppedNonExclusive++
      continue
    }

    const ips = (hostIps.get(host) ?? []).filter((ip) => {
      if (isReservedIp(ip)) return false
      return (ipToDomains.get(ip)?.size ?? 0) >= MIN_SEEN
    })
    const suffix = registrable(host)
    clusters.push({
      id: host,
      hosts: [host],
      suffixes: suffix !== host ? [suffix, host] : [host],
      ips,
      seen: Math.max(seen, MIN_SEEN),
      reviewed: true,
      exclusive: true,
      provenance: realSeen > 0 ? 'list+dns' : 'mx-hosts-seed',
    })
  }

  clusters.sort((a, b) => a.id.localeCompare(b.id))

  writeJson(CACHE_PATH, cache, true)
  writeJson(
    join(dataDir, 'infra.json'),
    {
      version: 2,
      updatedAt: TODAY,
      description:
        'Burner MX host/IP fingerprint (≥3 listed domains/host, shared-mx excluded, reserved IPs rejected, exclusive vs legit MX snapshot). Built by scripts/build-infra.ts.',
      minSeen: MIN_SEEN,
      clusterCount: clusters.length,
      hostCount: clusters.reduce((n, c) => n + c.hosts.length, 0),
      ipCount: clusters.reduce((n, c) => n + c.ips.length, 0),
      clusters,
    },
    false,
  )

  console.log(
    `Wrote infra.json: ${clusters.length} exclusive clusters, ${clusters.reduce((n, c) => n + c.ips.length, 0)} IPs (dropped ${droppedNonExclusive} non-exclusive)`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
