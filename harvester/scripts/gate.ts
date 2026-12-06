/**
 * FP / delta guards before proposing a data PR.
 * Output: harvester/out/gate-report.json (+ proposed-disposable.json when safe)
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(root, '..')
const outDir = join(root, 'out')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function main(): void {
  mkdirSync(outDir, { recursive: true })
  const current = loadJson<{ domains: string[] }>(join(repoRoot, 'data', 'disposable.json')).domains
  const allow = new Set(
    loadJson<{ domains: string[] }>(join(repoRoot, 'data', 'allowlist.json')).domains.map((d) =>
      d.toLowerCase(),
    ),
  )
  const forceRemove = new Set(
    loadJson<{ domains: string[] }>(join(repoRoot, 'data', 'force-remove.json')).domains.map((d) =>
      d.toLowerCase(),
    ),
  )
  const summaryPath = join(outDir, 'cluster-summary.json')
  const novel = existsSync(summaryPath)
    ? (loadJson<{ novelSample: string[] }>(summaryPath).novelSample ?? [])
    : []

  const rejected = novel.filter((d) => allow.has(d) || forceRemove.has(d))
  const acceptedNovel = novel.filter((d) => !allow.has(d) && !forceRemove.has(d))

  // Conservative: do not auto-expand disposable.json in the scaffold.
  // Harvested domains already in current stay; novel require human review.
  const proposed = [...current].sort()
  const removalRatio = 0
  const expansionRatio = acceptedNovel.length / Math.max(1, current.length)

  const ok = removalRatio <= 0.2 && expansionRatio <= 0.05
  const report = {
    at: new Date().toISOString(),
    currentCount: current.length,
    novelConsidered: novel.length,
    rejectedByAllowOrForce: rejected,
    acceptedNovelForReview: acceptedNovel,
    removalRatio,
    expansionRatio,
    deltaGuardOk: ok,
    note: 'Scaffold gate keeps proposed == current. Promote acceptedNovelForReview via human PR after MX/cluster verification.',
  }

  writeFileSync(join(outDir, 'gate-report.json'), `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(
    join(outDir, 'proposed-disposable.json'),
    `${JSON.stringify({ version: 1, count: proposed.length, domains: proposed }, null, 2)}\n`,
  )
  console.log(JSON.stringify({ deltaGuardOk: ok, novel: acceptedNovel.length }, null, 2))
  if (!ok) process.exit(1)
}

main()
