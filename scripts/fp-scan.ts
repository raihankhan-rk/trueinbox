/**
 * Scan the legitimate corpus for false positives.
 * Any flagged domain must appear in data/exceptions.json (justified disposable)
 * or data/fp-triage.json (acknowledged non-issue / removed). Untriaged FPs fail CI.
 *
 * Usage: pnpm eval:fp
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../src/index.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

interface Corpus {
  count: number
  sources: Record<string, number>
  domains: Array<{ domain: string; source: string }>
}

interface TriageFile {
  entries: Array<{
    domain: string
    disposition: 'keep-disposable' | 'removed' | 'false-positive-accepted'
    reason: string
  }>
}

async function main(): Promise<void> {
  const corpusPath = join(root, 'eval', 'corpora', 'legit-corpus.json')
  if (!existsSync(corpusPath)) {
    console.error('Missing legit corpus. Run pnpm eval:build-legit first.')
    process.exit(1)
  }
  const corpus = loadJson<Corpus>(corpusPath)
  const exceptions = new Set(
    loadJson<{ entries: Array<{ domain: string }> }>(
      join(root, 'data', 'exceptions.json'),
    ).entries.map((e) => e.domain.toLowerCase()),
  )
  const triagePath = join(root, 'data', 'fp-triage.json')
  const triage: TriageFile = existsSync(triagePath) ? loadJson(triagePath) : { entries: [] }
  const triageMap = new Map(triage.entries.map((e) => [e.domain.toLowerCase(), e]))

  const flagged: Array<{ domain: string; source: string; matched?: string }> = []

  // Throughput: check as emails
  for (const entry of corpus.domains) {
    const r = await check(`user@${entry.domain}`)
    if (r.verdict === 'disposable') {
      const matched = r.reasons.find((x) => x.code === 'disposable_domain')?.matched ?? entry.domain
      flagged.push({ domain: entry.domain, source: entry.source, matched })
    }
  }

  const untriaged: typeof flagged = []
  const justified: typeof flagged = []
  for (const f of flagged) {
    if (exceptions.has(f.domain) || triageMap.has(f.domain)) justified.push(f)
    else untriaged.push(f)
  }

  const report = {
    corpusSize: corpus.count,
    corpusSources: corpus.sources,
    flaggedCount: flagged.length,
    falsePositiveRate: corpus.count === 0 ? 0 : flagged.length / corpus.count,
    justifiedCount: justified.length,
    untriagedCount: untriaged.length,
    flagged: flagged.sort((a, b) => a.domain.localeCompare(b.domain)),
    untriaged: untriaged.sort((a, b) => a.domain.localeCompare(b.domain)),
  }

  writeFileSync(
    join(root, 'eval', 'corpora', 'fp-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  )

  console.log(
    JSON.stringify(
      {
        corpusSize: report.corpusSize,
        flaggedCount: report.flaggedCount,
        falsePositiveRate: report.falsePositiveRate,
        justifiedCount: report.justifiedCount,
        untriagedCount: report.untriagedCount,
        untriaged: report.untriaged,
      },
      null,
      2,
    ),
  )

  if (untriaged.length > 0) {
    console.error(`FP scan failed: ${untriaged.length} untriaged flagged legit domain(s)`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
