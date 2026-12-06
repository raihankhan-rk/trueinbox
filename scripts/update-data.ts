/**
 * Pull upstream disposable-domain sources, gate secondary sources so noise and
 * legit domains stay out, dedupe, remove allowlist/relay/shared-infrastructure
 * collisions, and write deterministic (sorted) data files.
 *
 * Usage: pnpm data:update
 *
 * Primary source (disposable-email-domains) is ingested in full (minus filters).
 * Curated secondary sources are accepted only when a domain appears in ≥2
 * sources overall (primary+secondary) OR is hand-listed in manual-disposable.
 * Domains in the pinned Tranco top-100k are dropped unless listed in
 * exceptions.json. Big aggregators (amieiro, ivolo, eramitgupta, …) are NOT
 * imported wholesale.
 */
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = join(root, 'data')

const TODAY = new Date().toISOString().slice(0, 10)

type SourceKind = 'primary' | 'curated'

interface Source {
  id: string
  url: string
  license: string
  homepage: string
  kind: SourceKind
  /** How to parse the fetched body into domain strings. */
  format: 'lines' | 'fakefilter-json' | 'json-array'
}

const SOURCES: Source[] = [
  {
    id: 'disposable-email-domains',
    url: 'https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf',
    license: 'CC0-1.0',
    homepage: 'https://github.com/disposable-email-domains/disposable-email-domains',
    kind: 'primary',
    format: 'lines',
  },
  {
    id: '7c-fakefilter',
    url: 'https://raw.githubusercontent.com/7c/fakefilter/main/json/data_version2.json',
    license: 'MIT',
    homepage: 'https://github.com/7c/fakefilter',
    kind: 'curated',
    format: 'fakefilter-json',
  },
  {
    id: 'emailondeck',
    url: 'https://raw.githubusercontent.com/GeroldSetz/emailondeck.com-domains/master/emailondeck.com_domains_from_bdea.cc.txt',
    license: 'UNKNOWN',
    homepage: 'https://github.com/GeroldSetz/emailondeck.com-domains',
    kind: 'curated',
    format: 'lines',
  },
  {
    id: 'unkn0w',
    url: 'https://raw.githubusercontent.com/unkn0w/disposable-email-domain-list/main/domains.txt',
    license: 'MIT',
    homepage: 'https://github.com/unkn0w/disposable-email-domain-list',
    kind: 'curated',
    format: 'lines',
  },
  {
    id: 'mattketmo',
    url: 'https://raw.githubusercontent.com/MattKetmo/EmailChecker/master/res/throwaway_domains.txt',
    license: 'MIT',
    homepage: 'https://github.com/MattKetmo/EmailChecker',
    kind: 'curated',
    format: 'lines',
  },
  {
    id: 'castle',
    url: 'https://raw.githubusercontent.com/castle/disposable-email-domains/master/disposable-email-domains.txt',
    license: 'MIT',
    homepage: 'https://github.com/castle/disposable-email-domains',
    kind: 'curated',
    format: 'lines',
  },
]

interface AllowlistFile {
  domains: string[]
}

interface RelayFile {
  domains: Array<{ domain: string; provider: string }>
}

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function normalizeDomain(line: string): string | null {
  const d = line.trim().toLowerCase()
  if (!d || d.startsWith('#') || d.startsWith('!')) return null
  if (!/^[a-z0-9.-]+$/.test(d)) return null
  if (d.startsWith('.') || d.endsWith('.') || d.includes('..')) return null
  return d
}

function isUnder(domain: string, suffix: string): boolean {
  return domain === suffix || domain.endsWith(`.${suffix}`)
}

/** True if `domain` is exactly a shared parent (children of shared parents are OK). */
function isSharedParent(domain: string, shared: Set<string>): boolean {
  return shared.has(domain)
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'trueinbox-data-update/0.2 (+https://github.com/raihankhan-rk/trueinbox)',
    },
  })
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`)
  return res.text()
}

function parseDomains(body: string, format: Source['format']): string[] {
  const out: string[] = []
  if (format === 'lines') {
    for (const line of body.split(/\r?\n/)) {
      const domain = normalizeDomain(line)
      if (domain) out.push(domain)
    }
    return out
  }
  if (format === 'json-array') {
    const arr = JSON.parse(body) as unknown
    if (!Array.isArray(arr)) throw new Error('expected JSON array')
    for (const item of arr) {
      const domain = normalizeDomain(String(item))
      if (domain) out.push(domain)
    }
    return out
  }
  if (format === 'fakefilter-json') {
    const data = JSON.parse(body) as { domains?: Record<string, unknown> }
    for (const key of Object.keys(data.domains ?? {})) {
      const domain = normalizeDomain(key)
      if (domain) out.push(domain)
    }
    return out
  }
  return out
}

function blockedByPolicy(
  domain: string,
  allowlist: Set<string>,
  relays: Set<string>,
  shared: Set<string>,
  forceRemove: Set<string>,
): string | null {
  if (isSharedParent(domain, shared)) return 'shared-infrastructure parent'
  if (forceRemove.has(domain)) return 'force-remove'
  for (const a of allowlist) {
    if (isUnder(domain, a)) return `allowlist ${a}`
  }
  for (const r of relays) {
    if (isUnder(domain, r)) return `relay ${r}`
  }
  return null
}

async function main(): Promise<void> {
  const allowlist = new Set(
    loadJson<AllowlistFile>(join(dataDir, 'allowlist.json')).domains.map((d) => d.toLowerCase()),
  )
  const relays = new Set(
    loadJson<RelayFile>(join(dataDir, 'relay.json')).domains.map((e) => e.domain.toLowerCase()),
  )
  const shared = new Set(
    loadJson<{ domains: string[] }>(join(dataDir, 'shared-infrastructure.json')).domains.map((d) =>
      d.toLowerCase(),
    ),
  )
  const forceRemove = new Set(
    loadJson<{ domains: string[] }>(join(dataDir, 'force-remove.json')).domains.map((d) =>
      d.toLowerCase(),
    ),
  )
  const exceptions = new Set(
    loadJson<{ entries: Array<{ domain: string }> }>(join(dataDir, 'exceptions.json')).entries.map(
      (e) => e.domain.toLowerCase(),
    ),
  )

  const trancoPath = join(dataDir, 'tranco-top100k.json')
  const trancoTop = new Set<string>()
  if (existsSync(trancoPath)) {
    const pinned = loadJson<{ domains: string[] }>(trancoPath)
    for (const d of pinned.domains) trancoTop.add(d.toLowerCase())
  }

  /** domain → set of source ids that listed it */
  const domainSources = new Map<string, Set<string>>()
  const provenance: Array<{
    source: string
    license: string
    homepage: string
    fetchedAt: string
    rawCount: number
    acceptedCount: number
    kind: SourceKind
  }> = []

  for (const source of SOURCES) {
    const text = await fetchText(source.url)
    const domains = parseDomains(text, source.format)
    let rawCount = 0
    for (const domain of domains) {
      rawCount++
      const set = domainSources.get(domain) ?? new Set<string>()
      set.add(source.id)
      domainSources.set(domain, set)
    }
    provenance.push({
      source: source.id,
      license: source.license,
      homepage: source.homepage,
      fetchedAt: TODAY,
      rawCount,
      acceptedCount: 0, // filled after gating
      kind: source.kind,
    })
    console.log(`Fetched ${source.id}: ${rawCount} domains`)
  }

  const primaryIds = new Set(SOURCES.filter((s) => s.kind === 'primary').map((s) => s.id))

  // Merge hand-curated supplements (always eligible; still subject to policy filters).
  const manual = loadJson<{ domains: string[] }>(join(dataDir, 'manual-disposable.json'))
  let manualRaw = 0
  for (const raw of manual.domains) {
    const domain = normalizeDomain(raw)
    if (!domain) continue
    manualRaw++
    const set = domainSources.get(domain) ?? new Set<string>()
    set.add('trueinbox-manual')
    domainSources.set(domain, set)
  }
  provenance.push({
    source: 'trueinbox-manual',
    license: 'MIT',
    homepage: 'https://github.com/raihankhan-rk/trueinbox/blob/main/data/manual-disposable.json',
    fetchedAt: TODAY,
    rawCount: manualRaw,
    acceptedCount: 0,
    kind: 'primary',
  })

  const filtered: string[] = []
  const dropped: Array<{ domain: string; why: string }> = []
  const acceptedBySource = new Map<string, number>()

  for (const [domain, sources] of domainSources) {
    const policy = blockedByPolicy(domain, allowlist, relays, shared, forceRemove)
    if (policy) {
      dropped.push({ domain, why: policy })
      continue
    }

    const inPrimary = [...sources].some((s) => primaryIds.has(s) || s === 'trueinbox-manual')
    const sourceCount = sources.size
    // Gate: primary/manual always OK; curated-only needs ≥2-source agreement.
    if (!inPrimary && sourceCount < 2) {
      dropped.push({ domain, why: `curated-single-source (${[...sources].join(',')})` })
      continue
    }

    // Tranco top-100k: drop unless justified exception (real temp-mail products).
    if (trancoTop.has(domain) && !exceptions.has(domain)) {
      dropped.push({ domain, why: 'tranco-top100k' })
      continue
    }

    filtered.push(domain)
    for (const s of sources) {
      acceptedBySource.set(s, (acceptedBySource.get(s) ?? 0) + 1)
    }
  }

  for (const p of provenance) {
    p.acceptedCount = acceptedBySource.get(p.source) ?? 0
  }

  filtered.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

  writeJson(join(dataDir, 'disposable.json'), {
    version: 2,
    updatedAt: TODAY,
    count: filtered.length,
    domains: filtered,
  })

  writeJson(join(dataDir, 'provenance.json'), {
    version: 2,
    updatedAt: TODAY,
    sources: provenance,
    gating: {
      curatedMinSources: 2,
      dropTrancoTop100kUnlessException: true,
      excludedWholesaleAggregators: [
        'amieiro/disposable-email-domains',
        'eramitgupta/disposable-email',
        'ivolo/disposable-email-domains',
        'disposable/disposable-email-domains',
        'FGRibreau/mailchecker',
        'wesbos/burner-email-providers',
        'groundcat/disposable-email-domain-list',
      ],
    },
    notes:
      'Primary source domains are accepted subject to allow/relay/shared/force-remove filters. Curated secondary domains require ≥2-source agreement (or manual listing). Tranco top-100k domains require an exceptions.json entry. Shared-infrastructure parents are never listed; specific children may remain.',
  })

  const dropReasons = new Map<string, number>()
  for (const d of dropped) {
    const key = d.why.split(' ')[0]!
    dropReasons.set(key, (dropReasons.get(key) ?? 0) + 1)
  }
  console.log(`Dropped ${dropped.length} domain(s):`, Object.fromEntries(dropReasons))
  console.log(`Wrote ${filtered.length} disposable domains (${TODAY})`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
