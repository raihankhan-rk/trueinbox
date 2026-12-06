/**
 * Aggregate curated open lists as *candidates* (not truth).
 * Output: harvester/out/aggregate.json
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeDomain } from '../adapters/types.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'out')

const SOURCES = [
  {
    id: 'disposable-email-domains',
    url: 'https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf',
  },
  {
    id: '7c-fakefilter',
    url: 'https://raw.githubusercontent.com/7c/fakefilter/main/json/data_version2.json',
    format: 'fakefilter' as const,
  },
]

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const bySource: Record<string, string[]> = {}
  const all = new Set<string>()

  for (const source of SOURCES) {
    const res = await fetch(source.url, {
      headers: { 'user-agent': 'trueinbox-harvester/0.3' },
    })
    if (!res.ok) {
      console.warn(`${source.id}: HTTP ${res.status}`)
      bySource[source.id] = []
      continue
    }
    const text = await res.text()
    const domains: string[] = []
    if (source.format === 'fakefilter') {
      const data = JSON.parse(text) as { domains?: Record<string, unknown> }
      for (const key of Object.keys(data.domains ?? {})) {
        const d = normalizeDomain(key)
        if (d) domains.push(d)
      }
    } else {
      for (const line of text.split(/\r?\n/)) {
        const d = normalizeDomain(line)
        if (d) domains.push(d)
      }
    }
    bySource[source.id] = [...new Set(domains)].sort()
    for (const d of bySource[source.id]!) all.add(d)
    console.log(`${source.id}: ${bySource[source.id]!.length}`)
  }

  writeFileSync(
    join(outDir, 'aggregate.json'),
    `${JSON.stringify(
      {
        aggregatedAt: new Date().toISOString(),
        sources: bySource,
        domains: [...all].sort(),
        count: all.size,
        note: 'Candidates only — must pass cluster + FP gates before promotion.',
      },
      null,
      2,
    )}\n`,
  )
  console.log(`Wrote aggregate.json (${all.size})`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
