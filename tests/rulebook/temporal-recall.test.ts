import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'

interface TemporalFixture {
  recall: number
  minRecall: number
  sample: Array<{ domain: string; mxHosts: string[]; expectHit: boolean }>
  hits: number
  futureWithMx: number
}

describe('temporal / future-domain recall regression', () => {
  it('train-fingerprint recall on held-out domains stays ≥ 50%', async () => {
    const path = join(process.cwd(), 'eval/corpora/temporal-holdout.json')
    expect(existsSync(path)).toBe(true)
    const fixture = JSON.parse(readFileSync(path, 'utf8')) as TemporalFixture

    // Primary gate: the pinned fixture recall itself (built offline from DNS cache)
    expect(fixture.recall).toBeGreaterThanOrEqual(fixture.minRecall)
    expect(fixture.futureWithMx).toBeGreaterThan(100)

    // Secondary: public API infra path catches expectHit MX hosts on a synthetic
    // never-listed domain (forces infra_mx, not static_domain).
    const expectHits = fixture.sample.filter((s) => s.expectHit)
    let apiHits = 0
    const denom = Math.min(500, expectHits.length)
    for (const entry of expectHits.slice(0, denom)) {
      const infraOnly = await check('future@never-listed-temporal.test', {
        mx: true,
        mxResolver: async () => entry.mxHosts,
      })
      if (infraOnly.verdict === 'disposable') apiHits++
    }

    const rate = denom === 0 ? 1 : apiHits / denom
    expect(rate).toBeGreaterThanOrEqual(0.5)
  })
})
