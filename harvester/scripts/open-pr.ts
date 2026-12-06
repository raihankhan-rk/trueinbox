/**
 * Scaffold helper: summarize harvester/out for a human-reviewed data PR.
 * The GitHub Actions workflow opens the PR; this script only prints a body.
 *
 * Never publishes to npm. Never merges.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'out')

function readJson(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
}

function main(): void {
  const gate = readJson(join(outDir, 'gate-report.json'))
  const cluster = readJson(join(outDir, 'cluster-summary.json'))
  const novel = Array.isArray(gate?.acceptedNovelForReview)
    ? (gate!.acceptedNovelForReview as unknown[])
    : []

  const body = [
    '## Harvester candidates (human review)',
    '',
    '**No npm publish. Do not merge without reviewing MX/cluster evidence.**',
    '',
    `- Novel candidates: **${novel.length}**`,
    `- Cluster summary present: ${cluster ? 'yes' : 'no'}`,
    '',
    'Artifacts: `harvester/out/gate-report.json`, `harvester/out/cluster-summary.json`.',
    'Promote accepted domains into `data/manual-disposable.json` (or gated sources), then run `pnpm data:build-infra`.',
  ].join('\n')

  process.stdout.write(`${body}\n`)
  if (novel.length === 0) process.exitCode = 2
}

main()
