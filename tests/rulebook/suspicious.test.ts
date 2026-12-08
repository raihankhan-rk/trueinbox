import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'
import { combine } from '../../src/pipeline/combine.js'
import type { Evidence } from '../../src/types.js'

describe('suspicious verdict', () => {
  it('fires for two weak heuristic families (combiner)', () => {
    const evidence: Evidence[] = [
      { signal: 'tld_prior', leaning: 'disposable', strength: 'weak', detail: 'xyz' },
      { signal: 'lexical', leaning: 'disposable', strength: 'weak', detail: 'random_label' },
    ]
    const r = combine({
      email: 'u@abcdef0123456789.xyz',
      domain: 'abcdef0123456789.xyz',
      evidence,
      dataVersion: 'test',
    })
    expect(r.verdict).toBe('suspicious')
    expect(r.confidence).toBe('likely')
    expect(r.reasons[0]?.code).toBe('suspicious_signals')
  })

  it('is reachable via public API with heuristics enabled', async () => {
    // Long hex label + cheap TLD → tld_prior + lexical
    const r = await check('u@a1b2c3d4e5f67890abcd.xyz', { heuristics: true })
    expect(r.verdict).toBe('suspicious')
    expect(r.confidence).toBe('likely')
  })

  it('never becomes disposable from weak-only evidence', async () => {
    const r = await check('u@a1b2c3d4e5f67890abcd.xyz', { heuristics: true })
    expect(r.verdict).not.toBe('disposable')
  })
})
