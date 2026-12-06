/**
 * Holdout evaluation: live harvest domains (positive) + sample of legit corpus
 * (negative) that were NOT used to author the curated eval/cases.json.
 *
 * This is independent of the 61-case curated smoke set.
 *
 * Usage: pnpm eval:holdout
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { check, isDisposable } from '../src/index.js'
import type { HarvestedDomain } from '../eval/harvest/harvest-live.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function stableSample<T extends { domain: string }>(items: T[], n: number, seed: string): T[] {
  const scored = items.map((item) => ({
    item,
    key: createHash('sha256')
      .update(seed + '\0' + item.domain)
      .digest('hex'),
  }))
  scored.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return scored.slice(0, n).map((s) => s.item)
}

async function main(): Promise<void> {
  const snapPath = join(root, 'eval', 'harvest', 'live-snapshot.json')
  const corpusPath = join(root, 'eval', 'corpora', 'legit-corpus.json')
  if (!existsSync(snapPath) || !existsSync(corpusPath)) {
    console.error('Need live snapshot and legit corpus. Run harvest + build-legit first.')
    process.exit(1)
  }

  const snap = loadJson<{ domains: HarvestedDomain[]; harvestedAt: string }>(snapPath)
  const corpus = loadJson<{
    domains: Array<{ domain: string; source: string }>
    count: number
  }>(corpusPath)

  // Exclude domains already named in curated eval cases (avoid grading homework).
  const curated = loadJson<{ cases: Array<{ email: string }> }>(join(root, 'eval', 'cases.json'))
  const curatedDomains = new Set(
    curated.cases
      .map((c) => c.email.split('@')[1]?.toLowerCase())
      .filter((x): x is string => Boolean(x)),
  )

  // Disposable products that legitimately appear in Tranco (exceptions.json) are
  // not holdout negatives — flagging them is correct, not a false positive.
  const justifiedDisposable = new Set(
    loadJson<{ entries: Array<{ domain: string }> }>(
      join(root, 'data', 'exceptions.json'),
    ).entries.map((e) => e.domain.toLowerCase()),
  )

  const positives = snap.domains.filter((d) => !curatedDomains.has(d.domain))
  const negativesPool = corpus.domains.filter(
    (d) => !curatedDomains.has(d.domain) && !justifiedDisposable.has(d.domain),
  )
  // Cap negatives for runtime while remaining large; deterministic sample.
  const negatives = stableSample(
    negativesPool,
    Math.min(20_000, negativesPool.length),
    'holdout-v1',
  )

  let tp = 0
  let fn = 0
  let tn = 0
  let fp = 0
  const fpList: string[] = []
  const fnList: string[] = []

  for (const d of positives) {
    const email = d.sampleEmail ?? `holdout@${d.domain}`
    const hit = isDisposable(email) || (await check(email)).verdict === 'disposable'
    if (hit) tp++
    else {
      fn++
      fnList.push(d.domain)
    }
  }

  for (const d of negatives) {
    const r = await check(`holdout@${d.domain}`)
    if (r.verdict === 'disposable') {
      fp++
      fpList.push(d.domain)
    } else tn++
  }

  const precision = tp + fp === 0 ? 1 : tp / (tp + fp)
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn)
  const fpr = fp + tn === 0 ? 0 : fp / (fp + tn)

  const report = {
    note: 'Holdout is independent of eval/cases.json. Positives = live harvest minus curated domains. Negatives = deterministic sample of legit corpus minus curated domains and minus exceptions.json (Tranco-ranked disposable products, which are true positives when flagged).',
    harvestedAt: snap.harvestedAt,
    positives: positives.length,
    negatives: negatives.length,
    negativesPool: negativesPool.length,
    tp,
    fp,
    tn,
    fn,
    precision,
    recall,
    falsePositiveRate: fpr,
    fpList: fpList.sort(),
    fnList: fnList.sort(),
  }

  writeFileSync(
    join(root, 'eval', 'holdout-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  )
  console.log(JSON.stringify(report, null, 2))

  // Fail CI on holdout false positives (precision regressions against legit corpus).
  if (fp > 0) {
    console.error(`Holdout FP regression: ${fp} domains`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
