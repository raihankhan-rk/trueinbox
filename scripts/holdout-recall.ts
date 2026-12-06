/**
 * Holdout recall against pinned curated-list domains that were NOT in the
 * primary build source at pin time. Measures static recall and optional MX
 * recall (injected resolver map when present).
 *
 * Fails CI if static recall regresses to 0 or falls below the pinned floor.
 *
 * Usage: pnpm eval:holdout-recall
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, isDisposable } from '../src/index.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Minimum acceptable static recall on the pinned holdout-positive sample. */
const STATIC_RECALL_FLOOR = 0.25

interface HoldoutFile {
  version: number
  pinnedAt: string
  description: string
  domains: Array<{
    domain: string
    sources?: string[]
    note?: string
  }>
  mxFixtures?: Array<{ domain: string; mxHosts: string[] }>
}

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

async function main(): Promise<void> {
  const path = join(root, 'eval', 'corpora', 'holdout-positives.json')
  if (!existsSync(path)) {
    console.error('Missing eval/corpora/holdout-positives.json')
    process.exit(1)
  }
  const holdout = loadJson<HoldoutFile>(path)
  const mxMap = new Map(
    (holdout.mxFixtures ?? []).map((f) => [
      f.domain.toLowerCase(),
      f.mxHosts.map((h) => h.toLowerCase()),
    ]),
  )

  let staticHits = 0
  let mxHits = 0
  let mxEligible = 0
  const staticMisses: string[] = []
  const mxMisses: string[] = []

  for (const entry of holdout.domains) {
    const domain = entry.domain.toLowerCase()
    const email = `holdout@${domain}`
    const staticHit = isDisposable(email) || (await check(email)).verdict === 'disposable'
    if (staticHit) staticHits++
    else staticMisses.push(domain)

    const hosts = mxMap.get(domain)
    if (hosts) {
      mxEligible++
      const r = await check(email, {
        mx: true,
        mxResolver: async () => hosts,
      })
      if (r.verdict === 'disposable') mxHits++
      else if (!staticHit) mxMisses.push(domain)
    }
  }

  const n = holdout.domains.length
  const staticRecall = n === 0 ? 1 : staticHits / n
  const mxRecall = mxEligible === 0 ? null : mxHits / mxEligible
  // Combined: static OR mx fixture hit
  let combinedHits = 0
  for (const entry of holdout.domains) {
    const domain = entry.domain.toLowerCase()
    const email = `holdout@${domain}`
    if (isDisposable(email) || (await check(email)).verdict === 'disposable') {
      combinedHits++
      continue
    }
    const hosts = mxMap.get(domain)
    if (hosts) {
      const r = await check(email, { mx: true, mxResolver: async () => hosts })
      if (r.verdict === 'disposable') combinedHits++
    }
  }
  const combinedRecall = n === 0 ? 1 : combinedHits / n

  const report = {
    pinnedAt: holdout.pinnedAt,
    n,
    staticHits,
    staticRecall,
    staticRecallFloor: STATIC_RECALL_FLOOR,
    mxEligible,
    mxHits,
    mxRecall,
    combinedHits,
    combinedRecall,
    staticMisses: staticMisses.sort(),
    mxMisses: mxMisses.sort(),
  }

  writeFileSync(
    join(root, 'eval', 'corpora', 'holdout-recall-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  )
  console.log(JSON.stringify(report, null, 2))

  if (staticRecall < STATIC_RECALL_FLOOR) {
    console.error(
      `Holdout static recall ${staticRecall.toFixed(4)} below floor ${STATIC_RECALL_FLOOR}`,
    )
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
