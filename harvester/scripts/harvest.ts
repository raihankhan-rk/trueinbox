/**
 * Best-effort harvest of provider domain menus.
 * Output: harvester/out/harvest.json
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adapters } from '../adapters/index.js'
import { normalizeDomain } from '../adapters/types.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'out')
const TODAY = new Date().toISOString()

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const byProvider: Record<string, string[]> = {}
  const all = new Set<string>()

  for (const adapter of adapters) {
    try {
      const domains = (await adapter.fetchDomains())
        .map(normalizeDomain)
        .filter((d): d is string => Boolean(d))
      byProvider[adapter.id] = [...new Set(domains)].sort()
      for (const d of byProvider[adapter.id]!) all.add(d)
      console.log(`${adapter.id}: ${byProvider[adapter.id]!.length}`)
    } catch (err) {
      console.warn(`${adapter.id} failed:`, err instanceof Error ? err.message : err)
      byProvider[adapter.id] = []
    }
  }

  const payload = {
    harvestedAt: TODAY,
    providers: byProvider,
    domains: [...all].sort(),
    count: all.size,
  }
  writeFileSync(join(outDir, 'harvest.json'), `${JSON.stringify(payload, null, 2)}\n`)
  console.log(`Wrote harvest.json (${all.size} domains)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
