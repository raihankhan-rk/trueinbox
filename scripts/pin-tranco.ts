/**
 * Download Tranco top-1M and pin the top N domains for deterministic CI.
 * Usage: pnpm tsx scripts/pin-tranco.ts
 */
import { createWriteStream, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const TOP_N = 10_000
const TODAY = new Date().toISOString().slice(0, 10)

async function main(): Promise<void> {
  const zipPath = join(tmpdir(), 'tranco-top-1m.csv.zip')
  const res = await fetch('https://tranco-list.eu/top-1m.csv.zip')
  if (!res.ok || !res.body) throw new Error(`Tranco fetch failed: ${res.status}`)

  const file = createWriteStream(zipPath)
  await pipeline(Readable.fromWeb(res.body as never), file)

  const csv = execFileSync('unzip', ['-p', zipPath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const domains: string[] = []
  for (const line of csv.split(/\r?\n/)) {
    if (!line) continue
    const parts = line.split(',')
    const domain = parts[1]?.trim().toLowerCase()
    if (!domain) continue
    domains.push(domain)
    if (domains.length >= TOP_N) break
  }

  mkdirSync(join(root, 'data'), { recursive: true })
  const out = {
    version: 1,
    source: 'https://tranco-list.eu/top-1m.csv.zip',
    pinnedAt: TODAY,
    count: domains.length,
    domains,
  }
  writeFileSync(join(root, 'data', 'tranco-top.json'), `${JSON.stringify(out)}\n`, 'utf8')
  console.log(`Pinned ${domains.length} Tranco domains → data/tranco-top.json`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
