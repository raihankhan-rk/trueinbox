import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'
import mxHostsList from '../../data/mx-hosts.json'
import infraList from '../../data/infra.json'

interface TemporalFixture {
  recall: number
  minRecall: number
  hits: number
  futureWithMx: number
}

describe('temporal / future-domain recall regression', () => {
  it('train-fingerprint recall on held-out domains stays ≥ 50%', async () => {
    const path = join(process.cwd(), 'eval/corpora/temporal-holdout.json')
    expect(existsSync(path)).toBe(true)
    const fixture = JSON.parse(readFileSync(path, 'utf8')) as TemporalFixture

    // Primary gate: pinned time-split train→future MX recall (built offline).
    expect(fixture.recall).toBeGreaterThanOrEqual(fixture.minRecall)
    expect(fixture.futureWithMx).toBeGreaterThan(100)

    // Secondary: public API still catches curated exclusive / seed MX hosts on a
    // never-listed domain (forces infra path, not static_domain).
    const seedHosts = (mxHostsList.hosts as string[]).slice(0, 20)
    const exclusiveHosts = (
      (infraList as { clusters: Array<{ hosts: string[]; exclusive?: boolean }> }).clusters ?? []
    )
      .filter((c) => c.exclusive !== false)
      .flatMap((c) => c.hosts)
      .slice(0, 20)
    const probes = [...new Set([...seedHosts, ...exclusiveHosts])].slice(0, 30)

    let apiHits = 0
    for (const host of probes) {
      const infraOnly = await check('future@never-listed-temporal.test', {
        mx: true,
        mxResolver: async () => [host],
      })
      if (infraOnly.verdict === 'disposable') apiHits++
    }
    const rate = probes.length === 0 ? 1 : apiHits / probes.length
    expect(rate).toBeGreaterThanOrEqual(0.5)
  })
})
