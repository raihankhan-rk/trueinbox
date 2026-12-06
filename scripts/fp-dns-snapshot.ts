/**
 * FP gate against a pinned DNS snapshot (no live DNS in CI).
 *
 * Reads eval/corpora/dns-snapshots/legit-mx.json — domain → mxHosts —
 * and asserts that enabling MX does not create untriaged disposable hits
 * beyond exceptions / fp-triage.
 *
 * Usage: pnpm eval:fp-dns
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../src/index.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

async function main(): Promise<void> {
  const snapPath = join(root, 'eval', 'corpora', 'dns-snapshots', 'legit-mx.json')
  if (!existsSync(snapPath)) {
    console.error('Missing pinned DNS snapshot. Run pnpm eval:build-dns-snapshot first.')
    process.exit(1)
  }
  const snap = loadJson<{
    domains: Array<{ domain: string; source: string; mxHosts: string[] }>
  }>(snapPath)

  const exceptions = new Set(
    loadJson<{ entries: Array<{ domain: string }> }>(
      join(root, 'data', 'exceptions.json'),
    ).entries.map((e) => e.domain.toLowerCase()),
  )
  const triage = loadJson<{ entries: Array<{ domain: string }> }>(
    join(root, 'data', 'fp-triage.json'),
  )
  const triageSet = new Set(triage.entries.map((e) => e.domain.toLowerCase()))

  const flagged: Array<{ domain: string; source: string; reason?: string }> = []
  for (const entry of snap.domains) {
    const r = await check(`fp@${entry.domain}`, {
      mx: true,
      mxResolver: async () => entry.mxHosts,
    })
    if (r.verdict === 'disposable') {
      if (r.reasons.some((x) => x.code === 'typo_domain')) continue
      if (exceptions.has(entry.domain) || triageSet.has(entry.domain)) continue
      // Static-list hits on legit snapshot domains are also FPs unless justified
      const item: { domain: string; source: string; reason?: string } = {
        domain: entry.domain,
        source: entry.source,
      }
      if (r.reasons[0]?.code) item.reason = r.reasons[0].code
      flagged.push(item)
    }
  }

  const report = {
    snapshotSize: snap.domains.length,
    flaggedCount: flagged.length,
    ratePer10k: snap.domains.length ? (flagged.length / snap.domains.length) * 10_000 : 0,
    flagged: flagged.sort((a, b) => a.domain.localeCompare(b.domain)),
  }
  writeFileSync(
    join(root, 'eval', 'corpora', 'dns-snapshots', 'fp-dns-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
  )
  console.log(JSON.stringify(report, null, 2))

  // Gate: 0 untriaged FPs on the pinned snapshot
  if (flagged.length > 0) {
    console.error(`DNS-snapshot FP gate failed: ${flagged.length} untriaged`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
