/**
 * Build a pinned MX snapshot for legit corpora (offline FP gate).
 * Uses the infra-build cache when available; otherwise resolves live.
 *
 * Usage: pnpm eval:build-dns-snapshot
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resolver } from 'node:dns/promises'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'eval', 'corpora', 'dns-snapshots')
const TODAY = new Date().toISOString().slice(0, 10)

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const resolver = new Resolver()
  const cachePath = join(outDir, 'infra-build-cache.json')
  const cache = existsSync(cachePath)
    ? loadJson<{ mx: Record<string, string[]> }>(cachePath)
    : { mx: {} as Record<string, string[]> }

  const entries: Array<{ domain: string; source: string }> = []
  const realPath = join(root, 'eval', 'corpora', 'real-address-domains.json')
  if (existsSync(realPath)) {
    const real = loadJson<{ domains: Array<{ domain: string; source: string }> }>(realPath)
    for (const d of real.domains) entries.push({ domain: d.domain, source: d.source })
  }

  // Sample from legit corpus (first 2k + last 2k for diversity without huge files)
  const legitPath = join(root, 'eval', 'corpora', 'legit-corpus.json')
  if (existsSync(legitPath)) {
    const legit = loadJson<{ domains: Array<{ domain: string; source: string }> }>(legitPath)
    const mid = Math.floor(legit.domains.length / 2)
    for (const d of legit.domains.slice(0, 1500)) entries.push(d)
    for (const d of legit.domains.slice(mid, mid + 500)) entries.push(d)
    for (const d of legit.domains.slice(-1500)) entries.push(d)
  }

  // Dedup
  const seen = new Set<string>()
  const unique: Array<{ domain: string; source: string }> = []
  for (const e of entries) {
    const d = e.domain.toLowerCase()
    if (seen.has(d)) continue
    seen.add(d)
    unique.push({ domain: d, source: e.source })
  }

  const out: Array<{ domain: string; source: string; mxHosts: string[] }> = []
  let i = 0
  for (const e of unique) {
    i++
    if (i % 200 === 0) console.log(`… ${i}/${unique.length}`)
    let hosts = cache.mx[e.domain]
    if (!hosts) {
      try {
        const records = await resolver.resolveMx(e.domain)
        hosts = records
          .sort((a, b) => a.priority - b.priority)
          .map((r) => r.exchange.replace(/\.$/, '').toLowerCase())
      } catch {
        hosts = []
      }
      cache.mx[e.domain] = hosts
    }
    // Keep domains that have MX (the interesting FP surface for infra signals)
    if (hosts.length) out.push({ domain: e.domain, source: e.source, mxHosts: hosts.slice(0, 5) })
  }

  writeFileSync(cachePath, `${JSON.stringify(cache)}\n`)
  writeFileSync(
    join(outDir, 'legit-mx.json'),
    `${JSON.stringify(
      {
        version: 1,
        pinnedAt: TODAY,
        count: out.length,
        notes:
          'Pinned MX answers for legit corpora used by eval:fp-dns. No live DNS required in CI.',
        domains: out.sort((a, b) => a.domain.localeCompare(b.domain)),
      },
      null,
      2,
    )}\n`,
  )
  console.log(`Wrote legit-mx snapshot: ${out.length} domains with MX`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
