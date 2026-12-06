/**
 * Pull upstream disposable-domain sources, dedupe, remove allowlist/relay/
 * shared-infrastructure collisions, and write deterministic (sorted) data files.
 *
 * Usage: pnpm data:update
 */
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = join(root, 'data')

const TODAY = new Date().toISOString().slice(0, 10)

const SOURCES = [
  {
    id: 'disposable-email-domains',
    url: 'https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf',
    license: 'CC0-1.0',
    homepage: 'https://github.com/disposable-email-domains/disposable-email-domains',
  },
] as const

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
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`)
  return res.text()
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

  const domainToSource = new Map<string, string>()
  const provenance: Array<{
    source: string
    license: string
    homepage: string
    fetchedAt: string
    count: number
  }> = []

  for (const source of SOURCES) {
    const text = await fetchText(source.url)
    let count = 0
    for (const line of text.split(/\r?\n/)) {
      const domain = normalizeDomain(line)
      if (!domain) continue
      if (
        allowlist.has(domain) ||
        relays.has(domain) ||
        isSharedParent(domain, shared) ||
        forceRemove.has(domain)
      ) {
        continue
      }
      if (!domainToSource.has(domain)) {
        domainToSource.set(domain, source.id)
        count++
      }
    }
    provenance.push({
      source: source.id,
      license: source.license,
      homepage: source.homepage,
      fetchedAt: TODAY,
      count,
    })
  }

  // Merge hand-curated supplements (fill upstream gaps; never override allow/relay/shared).
  const manual = loadJson<{ domains: string[] }>(join(dataDir, 'manual-disposable.json'))
  let manualCount = 0
  for (const raw of manual.domains) {
    const domain = normalizeDomain(raw)
    if (!domain) continue
    if (
      allowlist.has(domain) ||
      relays.has(domain) ||
      isSharedParent(domain, shared) ||
      forceRemove.has(domain)
    ) {
      continue
    }
    if (!domainToSource.has(domain)) {
      domainToSource.set(domain, 'trueinbox-manual')
      manualCount++
    }
  }
  provenance.push({
    source: 'trueinbox-manual',
    license: 'MIT',
    homepage: 'https://github.com/raihankhan-rk/trueinbox/blob/main/data/manual-disposable.json',
    fetchedAt: TODAY,
    count: manualCount,
  })

  const filtered: string[] = []
  const dropped: Array<{ domain: string; why: string }> = []
  for (const domain of domainToSource.keys()) {
    let blocked: string | null = null
    if (isSharedParent(domain, shared)) blocked = `shared-infrastructure parent`
    if (!blocked && forceRemove.has(domain)) blocked = `force-remove`
    if (!blocked) {
      for (const a of allowlist) {
        if (isUnder(domain, a)) {
          blocked = `allowlist ${a}`
          break
        }
      }
    }
    if (!blocked) {
      for (const r of relays) {
        if (isUnder(domain, r)) {
          blocked = `relay ${r}`
          break
        }
      }
    }
    if (blocked) dropped.push({ domain, why: blocked })
    else filtered.push(domain)
  }

  filtered.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

  writeJson(join(dataDir, 'disposable.json'), {
    version: 1,
    updatedAt: TODAY,
    count: filtered.length,
    domains: filtered,
  })

  writeJson(join(dataDir, 'provenance.json'), {
    version: 1,
    updatedAt: TODAY,
    sources: provenance,
    notes:
      'Domains are attributed to the first upstream source in SOURCES order. Shared-infrastructure parents are never listed; specific children may remain.',
  })

  if (dropped.length) {
    console.log(`Dropped ${dropped.length} colliding domain(s) (allow/relay/shared)`)
  }
  console.log(`Wrote ${filtered.length} disposable domains (${TODAY})`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
