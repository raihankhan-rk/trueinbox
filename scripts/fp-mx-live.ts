/**
 * Out-of-sample rotating MX false-alarm gate.
 *
 * Each run draws a deterministic (UTC-date-seeded) slice of Tranco ranks
 * 100_000–1_000_000, resolves MX via DoH under a time budget, and fails if the
 * mail-server disposable rate exceeds the threshold.
 *
 * Domains that error / timeout are skipped and counted separately (fail-open).
 *
 * Usage: pnpm eval:fp-mx-live
 * Env:
 *   FP_MX_LIVE_SAMPLE   sample size (default 2000)
 *   FP_MX_LIVE_MAX_FP   absolute FP cap (default 2)
 *   FP_MX_LIVE_MAX_RATE rate cap (default 0.0001 = 0.01%)
 *   FP_MX_LIVE_SEED     override date seed (YYYYMMDD)
 */
import { createHash } from 'node:crypto'
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../src/doh.js'
import { createDohDnsClient } from '../src/dns/doh-client.js'
import { createMemoryCache } from '../src/pipeline/cache.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SAMPLE = Number(process.env.FP_MX_LIVE_SAMPLE ?? 2000)
const MAX_FP = Number(process.env.FP_MX_LIVE_MAX_FP ?? 2)
const MAX_RATE = Number(process.env.FP_MX_LIVE_MAX_RATE ?? 0.0001)
const TIMEOUT_MS = Number(process.env.FP_MX_LIVE_TIMEOUT_MS ?? 2000)
const CONCURRENCY = Number(process.env.FP_MX_LIVE_CONCURRENCY ?? 20)

function todaySeed(): string {
  return process.env.FP_MX_LIVE_SEED ?? new Date().toISOString().slice(0, 10).replace(/-/g, '')
}

function hash01(seed: string, domain: string): number {
  const h = createHash('sha256').update(`${seed}\0${domain}`).digest()
  return ((h[0]! << 8) | h[1]!) / 0xffff
}

async function fetchTrancoTail(): Promise<string[]> {
  // Prefer a locally cached top-1m if present (eval corpora); else download.
  const local = join(root, 'eval', 'corpora', 'tranco-top-1m.csv')
  if (existsSync(local)) {
    const lines = readFileSync(local, 'utf8').split(/\r?\n/)
    const out: string[] = []
    for (const line of lines) {
      if (!line) continue
      const parts = line.split(',')
      const rank = Number(parts[0])
      const domain = parts[1]?.trim().toLowerCase()
      if (!domain || !Number.isFinite(rank)) continue
      if (rank > 100_000) out.push(domain)
    }
    return out
  }

  console.log('Downloading Tranco top-1m for live FP gate…')
  const res = await fetch('https://tranco-list.eu/top-1m.csv.zip')
  if (!res.ok || !res.body) throw new Error(`Tranco fetch failed: ${res.status}`)
  const { execFileSync } = await import('node:child_process')
  const { tmpdir } = await import('node:os')
  const { createWriteStream } = await import('node:fs')
  const { pipeline } = await import('node:stream/promises')
  const { Readable } = await import('node:stream')
  const zipPath = join(tmpdir(), 'tranco-fp-mx-live.zip')
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(zipPath))
  const csv = execFileSync('unzip', ['-p', zipPath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const out: string[] = []
  for (const line of csv.split(/\r?\n/)) {
    if (!line) continue
    const parts = line.split(',')
    const rank = Number(parts[0])
    const domain = parts[1]?.trim().toLowerCase()
    if (!domain || !Number.isFinite(rank)) continue
    if (rank > 100_000) out.push(domain)
  }
  return out
}

function loadExclusions(): Set<string> {
  const set = new Set<string>()
  for (const file of [
    'data/allowlist.json',
    'data/exceptions.json',
    'data/fp-triage.json',
    'data/disposable.json',
  ]) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    const j = JSON.parse(readFileSync(path, 'utf8')) as {
      domains?: string[] | Array<{ domain: string }>
      entries?: Array<{ domain: string }>
    }
    for (const d of j.domains ?? []) {
      if (typeof d === 'string') set.add(d.toLowerCase())
      else if (d && typeof d === 'object' && 'domain' in d) set.add(d.domain.toLowerCase())
    }
    for (const e of j.entries ?? []) set.add(e.domain.toLowerCase())
  }
  return set
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (true) {
      const i = next++
      if (i >= items.length) return
      out[i] = await fn(items[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()))
  return out
}

async function main(): Promise<void> {
  const seed = todaySeed()
  const exclusions = loadExclusions()
  const tail = await fetchTrancoTail()
  const eligible = tail.filter((d) => !exclusions.has(d))
  // Deterministic sample: take domains whose hash falls in the lowest SAMPLE/eligible fraction,
  // stable for a given seed.
  const scored = eligible.map((d) => ({ d, h: hash01(seed, d) })).sort((a, b) => a.h - b.h)
  const sample = scored.slice(0, Math.min(SAMPLE, scored.length)).map((x) => x.d)

  const dns = createDohDnsClient()
  const cache = createMemoryCache(8192)
  const flagged: Array<{ domain: string; reason?: string }> = []
  let errors = 0
  let live = 0

  await mapPool(sample, CONCURRENCY, async (domain) => {
    try {
      const r = await check(`fp@${domain}`, {
        mx: true,
        network: { dns, timeoutMs: TIMEOUT_MS },
        cache,
      })
      if (r.verdict === 'disposable') {
        const mxOnly = r.reasons.some(
          (x) => x.code === 'disposable_mx' || x.code === 'disposable_mx_ip',
        )
        const staticHit = r.reasons.some(
          (x) => x.code === 'disposable_domain' || x.code === 'typo_domain',
        )
        if (mxOnly && !staticHit) {
          const item: { domain: string; reason?: string } = { domain }
          if (r.reasons[0]?.code) item.reason = r.reasons[0].code
          flagged.push(item)
        }
      } else if (r.reasons.some((x) => x.code === 'mx_lookup_failed')) {
        errors++
      } else {
        live++
      }
    } catch {
      errors++
    }
    return null
  })

  const judged = sample.length - errors
  const rate = judged > 0 ? flagged.length / judged : 0
  const report = {
    seed,
    sampleSize: sample.length,
    judged,
    errors,
    liveApprox: live,
    flaggedCount: flagged.length,
    rate,
    maxFalsePositives: MAX_FP,
    maxRate: MAX_RATE,
    flagged: flagged.sort((a, b) => a.domain.localeCompare(b.domain)).slice(0, 30),
  }
  const outDir = join(root, 'eval', 'corpora', 'dns-snapshots')
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'fpmx-live-report.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify(report, null, 2))

  if (flagged.length > MAX_FP || rate > MAX_RATE) {
    console.error(
      `Live MX FP gate failed: ${flagged.length}/${judged} (rate=${rate}) exceeds ${MAX_FP} / ${MAX_RATE}`,
    )
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
