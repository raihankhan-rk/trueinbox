/**
 * Measure recall against the live-harvested disposable snapshot.
 * Reports list-only recall and MX-only recall (for domains not on the list).
 *
 * Usage: pnpm eval:live-recall
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDisposable } from '../src/index.js'
import { matchMxHost } from '../src/datasets.js'
import type { HarvestedDomain } from '../eval/harvest/harvest-live.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

async function main(): Promise<void> {
  const snapPath = join(root, 'eval', 'harvest', 'live-snapshot.json')
  if (!existsSync(snapPath)) {
    console.error('Missing live snapshot. Run pnpm eval:harvest first.')
    process.exit(1)
  }
  const snap = loadJson<{ harvestedAt: string; domains: HarvestedDomain[] }>(snapPath)
  const manual = loadJson<{ domains: string[] }>(join(root, 'data', 'manual-disposable.json'))

  let listHits = 0
  let mxOnlyHits = 0
  let misses = 0
  const missDetails: Array<{
    domain: string
    source: string
    mxHosts: string[]
    mxWouldCatch: boolean
    action: string
  }> = []

  for (const d of snap.domains) {
    const email = d.sampleEmail ?? `probe@${d.domain}`
    const listHit = isDisposable(email)
    if (listHit) {
      listHits++
      continue
    }

    const mxHosts = d.mxHosts ?? []
    const mxMatch = matchMxHost(mxHosts)
    if (mxMatch) {
      mxOnlyHits++
      continue
    }

    misses++
    const alreadyManual = manual.domains.includes(d.domain)
    missDetails.push({
      domain: d.domain,
      source: d.source,
      mxHosts,
      mxWouldCatch: false,
      action: alreadyManual ? 'already-in-manual' : 'needs-manual-or-explanation',
    })
  }

  const total = snap.domains.length
  const listRecall = total === 0 ? 1 : listHits / total
  const listOrMxRecall = total === 0 ? 1 : (listHits + mxOnlyHits) / total
  const mxOnlyRecallOnMisses =
    listHits === total ? null : mxOnlyHits / Math.max(1, total - listHits)

  // Counterfactual: for list hits, would MX alone have caught them?
  let mxWouldCatchIfMissing = 0
  const mxFingerprint: Array<{ domain: string; mxHosts: string[]; matched: string | null }> = []
  for (const d of snap.domains) {
    const mxHosts = d.mxHosts ?? []
    const mxMatch = matchMxHost(mxHosts)
    if (mxMatch) mxWouldCatchIfMissing++
    mxFingerprint.push({
      domain: d.domain,
      mxHosts,
      matched: mxMatch?.matched ?? null,
    })
  }

  const report = {
    harvestedAt: snap.harvestedAt,
    total,
    listHits,
    mxOnlyHits,
    misses,
    listOnlyRecall: listRecall,
    listOrMxRecall,
    mxOnlyRecallAmongListMisses: mxOnlyRecallOnMisses,
    counterfactualMxCatchRateIfRemovedFromList: total === 0 ? null : mxWouldCatchIfMissing / total,
    mxFingerprint,
    missDetails,
  }

  writeFileSync(
    join(root, 'eval', 'harvest', 'live-recall-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  )
  console.log(JSON.stringify(report, null, 2))

  // Soft signal: do not fail CI solely on live misses (domains rotate),
  // but fail if snapshot is empty.
  if (total === 0) {
    console.error('Live harvest snapshot is empty')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
