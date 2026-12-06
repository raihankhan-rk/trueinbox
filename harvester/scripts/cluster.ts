/**
 * Merge harvest + aggregate candidates and summarise against shipped infra.
 * Full MX resolution reuses `pnpm data:build-infra` on the proposed set.
 *
 * Output: harvester/out/cluster-summary.json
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
  const harvestPath = join(outDir, 'harvest.json')
  const aggregatePath = join(outDir, 'aggregate.json')
  const harvest = existsSync(harvestPath)
    ? loadJson<{ domains: string[] }>(harvestPath).domains
    : []
  const aggregate = existsSync(aggregatePath)
    ? loadJson<{ domains: string[] }>(aggregatePath).domains
    : []
  const current = new Set(
    loadJson<{ domains: string[] }>(join(repoRoot, 'data', 'disposable.json')).domains,
  )
  const infra = loadJson<{ clusters: Array<{ id: string; seen: number }> }>(
    join(repoRoot, 'data', 'infra.json'),
  )

  const candidates = new Set([...harvest, ...aggregate])
  const novel = [...candidates].filter((d) => !current.has(d)).sort()

  writeFileSync(
    join(outDir, 'cluster-summary.json'),
    `${JSON.stringify(
      {
        at: new Date().toISOString(),
        candidateCount: candidates.size,
        novelCount: novel.length,
        novelSample: novel.slice(0, 50),
        shippedInfraClusters: infra.clusters.length,
        nextStep:
          'Run gate.ts, then human-review novel domains whose MX matches a reviewed infra cluster before promoting into data/disposable.json.',
      },
      null,
      2,
    )}\n`,
  )
  console.log(`candidates=${candidates.size} novel=${novel.length}`)
}

main()
