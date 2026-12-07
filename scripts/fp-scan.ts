/**
 * Scan legitimate corpora for false positives.
 * Any flagged domain must appear in data/exceptions.json (justified disposable)
 * or data/fp-triage.json (acknowledged non-issue / removed). Untriaged FPs fail CI.
 *
 * Corpora (pinned snapshots under eval/corpora/):
 * - legit-corpus.json (Tranco 100k + universities + mailbox providers)
 * - real-address-domains.json (kernel / Enron-seed / SpamAssassin-seed / allowlist)
 * - tranco-1m-sample.json (deterministic sample of Tranco ranks 100k–1M + previously
 *   flagged Tranco-1M domains from the external accuracy eval)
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

interface CorpusEntry {
  domain: string
  source: string
}

interface TriageFile {
  entries: Array<{
    domain: string
    disposition: 'keep-disposable' | 'removed' | 'false-positive-accepted'
    reason: string
  }>
}

async function scan(
  entries: CorpusEntry[],
  exceptions: Set<string>,
  triageMap: Map<string, TriageFile['entries'][number]>,
): Promise<{
  flagged: Array<{ domain: string; source: string; matched?: string }>
  untriaged: Array<{ domain: string; source: string; matched?: string }>
  justified: Array<{ domain: string; source: string; matched?: string }>
}> {
  const flagged: Array<{ domain: string; source: string; matched?: string }> = []
  for (const entry of entries) {
    const r = await check(`user@${entry.domain}`)
    if (r.verdict === 'disposable') {
      // Typosquats are intentional rejects (reason typo_domain), not corpus FPs.
      if (r.reasons.some((x) => x.code === 'typo_domain')) continue
      const matched = r.reasons.find((x) => x.code === 'disposable_domain')?.matched ?? entry.domain
      flagged.push({ domain: entry.domain, source: entry.source, matched })
    }
  }

  const untriaged: typeof flagged = []
  const justified: typeof flagged = []
  for (const f of flagged) {
    if (exceptions.has(f.domain) || triageMap.has(f.domain) || exceptions.has(f.matched ?? '')) {
      justified.push(f)
    } else untriaged.push(f)
  }
  return { flagged, untriaged, justified }
}

async function main(): Promise<void> {
  const exceptions = new Set(
    loadJson<{ entries: Array<{ domain: string }> }>(
      join(root, 'data', 'exceptions.json'),
    ).entries.map((e) => e.domain.toLowerCase()),
  )
  const triagePath = join(root, 'data', 'fp-triage.json')
  const triage: TriageFile = existsSync(triagePath) ? loadJson(triagePath) : { entries: [] }
  const triageMap = new Map(triage.entries.map((e) => [e.domain.toLowerCase(), e]))

  const corpora: Array<{ name: string; path: string }> = [
    { name: 'legit-corpus', path: join(root, 'eval', 'corpora', 'legit-corpus.json') },
    {
      name: 'real-address',
      path: join(root, 'eval', 'corpora', 'real-address-domains.json'),
    },
    {
      name: 'tranco-1m-sample',
      path: join(root, 'eval', 'corpora', 'tranco-1m-sample.json'),
    },
  ]

  const allEntries: CorpusEntry[] = []
  const perCorpus: Record<
    string,
    {
      size: number
      flaggedCount: number
      untriagedCount: number
      untriaged: Array<{ domain: string; source: string; matched?: string }>
    }
  > = {}

  for (const c of corpora) {
    if (!existsSync(c.path)) {
      console.error(`Missing ${c.path}`)
      process.exit(1)
    }
    const data = loadJson<{ domains: CorpusEntry[]; count?: number }>(c.path)
    const entries = data.domains.map((d) => ({
      domain: d.domain.toLowerCase(),
      source: d.source || c.name,
    }))
    // Dedup within corpus by domain
    const seen = new Set<string>()
    const unique: CorpusEntry[] = []
    for (const e of entries) {
      if (seen.has(e.domain)) continue
      seen.add(e.domain)
      unique.push(e)
    }

    const result = await scan(unique, exceptions, triageMap)
    perCorpus[c.name] = {
      size: unique.length,
      flaggedCount: result.flagged.length,
      untriagedCount: result.untriaged.length,
      untriaged: result.untriaged.sort((a, b) => a.domain.localeCompare(b.domain)),
    }
    allEntries.push(...unique)
  }

  // Combined unique scan summary
  const combinedSeen = new Set<string>()
  const combinedUnique: CorpusEntry[] = []
  for (const e of allEntries) {
    if (combinedSeen.has(e.domain)) continue
    combinedSeen.add(e.domain)
    combinedUnique.push(e)
  }
  const combined = await scan(combinedUnique, exceptions, triageMap)

  const report = {
    corpusSize: combinedUnique.length,
    perCorpus,
    flaggedCount: combined.flagged.length,
    falsePositiveRate:
      combinedUnique.length === 0 ? 0 : combined.flagged.length / combinedUnique.length,
    justifiedCount: combined.justified.length,
    untriagedCount: combined.untriaged.length,
    flagged: combined.flagged.sort((a, b) => a.domain.localeCompare(b.domain)),
    untriaged: combined.untriaged.sort((a, b) => a.domain.localeCompare(b.domain)),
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
        perCorpus: report.perCorpus,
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

  if (combined.untriaged.length > 0) {
    console.error(`FP scan failed: ${combined.untriaged.length} untriaged flagged legit domain(s)`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
