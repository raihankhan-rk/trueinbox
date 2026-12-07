/**
 * Large out-of-sample MX false-alarm gate (offline, pinned snapshot).
 *
 * Uses the independent 0.3.0 benchmark's Tranco/real MX FPs as a regression
 * fixture. Fail CI if disposable rate via mail-server signals exceeds the
 * configured absolute / rate thresholds.
 *
 * Usage: pnpm eval:fp-mx
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../src/index.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

interface Fixture {
  tranco: Array<{ domain: string; mxHosts: string[]; ips: string[]; matchedHint: string }>
  realDomains: string[]
  maxFalsePositives: number
  maxRate: number
}

async function main(): Promise<void> {
  const path = join(root, 'eval', 'corpora', 'dns-snapshots', 'fpmx-regression.json')
  if (!existsSync(path)) {
    console.error('Missing fpmx-regression.json')
    process.exit(1)
  }
  const fixture = loadJson<Fixture>(path)
  const exceptions = new Set(
    loadJson<{ entries: Array<{ domain: string }> }>(
      join(root, 'data', 'exceptions.json'),
    ).entries.map((e) => e.domain.toLowerCase()),
  )
  const seedHosts = new Set(
    loadJson<{ hosts: string[] }>(join(root, 'data', 'mx-hosts.json')).hosts.map((h) =>
      h.toLowerCase(),
    ),
  )

  const flagged: Array<{ domain: string; source: string; reason?: string }> = []
  let skippedSeed = 0

  for (const entry of fixture.tranco) {
    if (exceptions.has(entry.domain)) continue
    // Domains whose benchmark match was a curated burner MX seed are out of
    // scope for the exclusivity/shared-mx FP gate (seed hits are intentional).
    const hint = (entry.matchedHint || '').toLowerCase()
    if (
      hint &&
      [...seedHosts].some((s) => hint === s || hint.endsWith(`.${s}`) || s.endsWith(`.${hint}`))
    ) {
      skippedSeed++
      continue
    }
    const hosts = entry.mxHosts.length
      ? entry.mxHosts
      : hint && !/^\d+(\.\d+){3}$/.test(hint)
        ? [hint]
        : ['mail.example.invalid']
    const ips = entry.ips.length ? entry.ips : /^\d+(\.\d+){3}$/.test(hint) ? [hint] : []

    const r = await check(`fp@${entry.domain}`, {
      mx: true,
      network: {
        dns: {
          async mx() {
            return { status: 'ok' as const, hosts }
          },
          async a() {
            return { status: 'ok' as const, ips: ips.length ? ips : ['203.0.113.9'] }
          },
        },
      },
    })
    if (r.verdict === 'disposable') {
      const item: { domain: string; source: string; reason?: string } = {
        domain: entry.domain,
        source: 'tranco-benchmark',
      }
      if (r.reasons[0]?.code) item.reason = r.reasons[0].code
      flagged.push(item)
    }
  }

  // Real corpora domains: only assert when we can inject a known-bad matched host
  // from the companion host CSV via shared-mx / reserved-IP guarantees — static
  // list hits are out of scope for this MX gate.
  for (const domain of fixture.realDomains) {
    if (exceptions.has(domain)) continue
    // Offline: unknown MX should not fingerprint-match after the exclusivity prune.
    const r = await check(`fp@${domain}`, {
      mx: true,
      mxResolver: async () => [`mail.${domain}`],
    })
    if (
      r.verdict === 'disposable' &&
      r.reasons.some((x) => x.code === 'disposable_mx' || x.code === 'disposable_mx_ip')
    ) {
      const item: { domain: string; source: string; reason?: string } = {
        domain,
        source: 'real-corpus',
      }
      if (r.reasons[0]?.code) item.reason = r.reasons[0].code
      flagged.push(item)
    }
  }

  const trancoFlagged = flagged.filter((f) => f.source === 'tranco-benchmark').length
  const denom = fixture.tranco.length - skippedSeed
  const rate = denom ? trancoFlagged / denom : 0
  const report = {
    denom,
    skippedSeed,
    flaggedCount: flagged.length,
    trancoFlagged,
    rate,
    maxFalsePositives: fixture.maxFalsePositives,
    maxRate: fixture.maxRate,
    flagged: flagged.sort((a, b) => a.domain.localeCompare(b.domain)).slice(0, 50),
  }
  writeFileSync(
    join(root, 'eval', 'corpora', 'dns-snapshots', 'fpmx-regression-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
  )
  console.log(JSON.stringify(report, null, 2))

  const trancoFp = report.trancoFlagged
  if (trancoFp > fixture.maxFalsePositives || rate > fixture.maxRate) {
    console.error(
      `MX FP regression gate failed: ${trancoFp}/${denom} (rate=${rate}) exceeds max ${fixture.maxFalsePositives} / ${fixture.maxRate}`,
    )
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
