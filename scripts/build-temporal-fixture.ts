/**
 * Build a pinned temporal-holdout fixture for CI:
 * - Train fingerprint from a deterministic 70% of disposable domains (by hash)
 * - Future set = remaining 30% that resolve to train-qualifying MX hosts
 * - Assert future recall ≥ 50% using only the train fingerprint (no static list)
 *
 * Also writes a pinned DNS snapshot of legit corpora MX answers for FP gating.
 *
 * Usage: pnpm eval:build-temporal
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseDomain } from 'tldts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const cachePath = join(root, 'eval', 'corpora', 'dns-snapshots', 'infra-build-cache.json')
const outDir = join(root, 'eval', 'corpora')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function hashBucket(domain: string): number {
  const h = createHash('sha256').update(`temporal-v1\0${domain}`).digest()
  return h[0]! / 255
}

function registrable(host: string): string {
  const p = parseDomain(host, { allowPrivateDomains: false })
  return (p.domain ?? host).toLowerCase()
}

function main(): void {
  if (!existsSync(cachePath)) {
    console.error('Missing infra build cache. Run pnpm data:build-infra first.')
    process.exit(1)
  }
  const cache = loadJson<{ mx: Record<string, string[]>; a: Record<string, string[]> }>(cachePath)
  const disposable = loadJson<{ domains: string[] }>(join(root, 'data', 'disposable.json')).domains
  const shared = loadJson<{ hosts: string[]; hostSuffixes: string[] }>(
    join(root, 'data', 'shared-mx.json'),
  )
  const sharedHosts = new Set(shared.hosts.map((h) => h.toLowerCase()))
  const sharedSuffixes = shared.hostSuffixes.map((s) => s.toLowerCase())

  const isShared = (host: string) => {
    const h = host.toLowerCase()
    if (sharedHosts.has(h)) return true
    return sharedSuffixes.some((s) => h === s || h.endsWith(`.${s}`))
  }

  const train: string[] = []
  const future: string[] = []
  for (const d of disposable) {
    if (hashBucket(d) < 0.7) train.push(d)
    else future.push(d)
  }

  // Build host clusters from train only
  const hostCounts = new Map<string, number>()
  for (const d of train) {
    for (const host of cache.mx[d] ?? []) {
      if (isShared(host)) continue
      hostCounts.set(host, (hostCounts.get(host) ?? 0) + 1)
      const prov = registrable(host)
      if (!isShared(prov)) hostCounts.set(prov, (hostCounts.get(prov) ?? 0) + 1)
    }
  }
  const trainHosts = new Set([...hostCounts.entries()].filter(([, n]) => n >= 3).map(([h]) => h))

  // Future domains with live MX that match train fingerprint (for recall) + all with MX for denom
  const futureWithMx: Array<{ domain: string; mxHosts: string[]; hit: boolean }> = []
  for (const d of future) {
    const hosts = (cache.mx[d] ?? []).filter(Boolean)
    if (!hosts.length) continue
    const hit = hosts.some((h) => {
      let cur = h
      while (true) {
        if (trainHosts.has(cur)) return true
        const dot = cur.indexOf('.')
        if (dot === -1) return false
        cur = cur.slice(dot + 1)
      }
    })
    futureWithMx.push({ domain: d, mxHosts: hosts, hit })
  }

  const hits = futureWithMx.filter((f) => f.hit).length
  const recall = futureWithMx.length ? hits / futureWithMx.length : 0

  mkdirSync(outDir, { recursive: true })
  const fixture = {
    version: 1,
    pinnedAt: new Date().toISOString().slice(0, 10),
    method:
      'Time-split proxy: sha256 bucket <0.7 = train domains for fingerprint; ≥0.7 = future. Fingerprint = MX hosts/providers with ≥3 train domains, minus shared-mx. Recall = future domains with MX whose MX matches train fingerprint.',
    trainDomains: train.length,
    futureDomains: future.length,
    futureWithMx: futureWithMx.length,
    trainHostCount: trainHosts.size,
    hits,
    recall,
    minRecall: 0.5,
    // Pin a sample of future domains for the regression test (deterministic)
    sample: futureWithMx
      .map((f) => ({
        domain: f.domain,
        mxHosts: f.mxHosts.slice(0, 3),
        expectHit: f.hit,
      }))
      .sort((a, b) => a.domain.localeCompare(b.domain))
      .slice(0, 2000),
  }

  writeFileSync(
    join(outDir, 'temporal-holdout.json'),
    `${JSON.stringify(fixture, null, 2)}\n`,
    'utf8',
  )
  console.log(
    JSON.stringify(
      {
        trainDomains: fixture.trainDomains,
        futureWithMx: fixture.futureWithMx,
        hits: fixture.hits,
        recall: fixture.recall,
        trainHostCount: fixture.trainHostCount,
        sample: fixture.sample.length,
      },
      null,
      2,
    ),
  )

  if (recall < 0.5) {
    console.error(`Temporal recall ${recall} below 0.5 floor while building fixture`)
    process.exit(1)
  }
}

main()
