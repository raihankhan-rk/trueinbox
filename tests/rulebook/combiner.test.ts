import { describe, expect, it } from 'vitest'
import { combine } from '../../src/pipeline/combine.js'
import type { Evidence } from '../../src/types.js'

const base = { email: 'u@example.com', domain: 'example.com', dataVersion: 'test' }

describe('combiner rulebook', () => {
  it('allowlist always wins over disposable evidence', () => {
    const evidence: Evidence[] = [
      { signal: 'allowlist', leaning: 'legit', strength: 'decisive', matched: 'gmail.com' },
      {
        signal: 'infra_mx',
        leaning: 'disposable',
        strength: 'strong',
        mxHost: 'mx.add5000.com',
        matched: 'add5000.com',
        cluster: 'add5000.com',
        seen: 100,
      },
    ]
    const r = combine({ ...base, domain: 'gmail.com', email: 'a@gmail.com', evidence })
    expect(r.verdict).toBe('ok')
    expect(r.confidence).toBe('certain')
  })

  it('static list alone → disposable/certain', () => {
    const r = combine({
      ...base,
      evidence: [
        {
          signal: 'static_domain',
          leaning: 'disposable',
          strength: 'decisive',
          matched: 'mailinator.com',
          source: 'disposable.json',
        },
      ],
    })
    expect(r).toMatchObject({ verdict: 'disposable', confidence: 'certain' })
  })

  it('single strong infra → disposable/likely', () => {
    const r = combine({
      ...base,
      evidence: [
        {
          signal: 'infra_mx',
          leaning: 'disposable',
          strength: 'strong',
          mxHost: 'mx.add5000.com',
          matched: 'add5000.com',
          cluster: 'add5000.com',
          seen: 50,
        },
      ],
    })
    expect(r).toMatchObject({ verdict: 'disposable', confidence: 'likely' })
  })

  it('two moderate from different families → disposable/likely', () => {
    const r = combine({
      ...base,
      evidence: [
        {
          signal: 'infra_ip',
          leaning: 'disposable',
          strength: 'moderate',
          ip: '1.2.3.4',
          matched: '1.2.3.4',
          cluster: 'c1',
          seen: 3,
        },
        {
          signal: 'feed',
          leaning: 'disposable',
          strength: 'moderate',
          feedVersion: '1',
        },
      ],
    })
    expect(r).toMatchObject({ verdict: 'disposable', confidence: 'likely' })
  })

  it('single moderate alone does not yield disposable', () => {
    const r = combine({
      ...base,
      evidence: [
        {
          signal: 'infra_ip',
          leaning: 'disposable',
          strength: 'moderate',
          ip: '1.2.3.4',
          matched: '1.2.3.4',
          cluster: 'c1',
          seen: 3,
        },
      ],
    })
    expect(r.verdict).toBe('ok')
  })

  it('weak signals alone never yield disposable — at most suspicious', () => {
    const r = combine({
      ...base,
      evidence: [
        { signal: 'tld_prior', leaning: 'disposable', strength: 'weak', detail: 'xyz' },
        { signal: 'mail_auth', leaning: 'disposable', strength: 'weak', detail: 'no_spf_dmarc' },
      ],
    })
    expect(r.verdict).toBe('suspicious')
    expect(r.confidence).toBe('likely')
  })

  it('single weak signal stays ok', () => {
    const r = combine({
      ...base,
      evidence: [{ signal: 'tld_prior', leaning: 'disposable', strength: 'weak', detail: 'xyz' }],
    })
    expect(r.verdict).toBe('ok')
  })

  it('DNS errors fail open as ok/likely', () => {
    const r = combine({
      ...base,
      evidence: [
        {
          signal: 'dns_status',
          leaning: 'neutral',
          strength: 'weak',
          status: 'error',
          detail: 'ETIMEOUT',
        },
      ],
    })
    expect(r).toMatchObject({
      verdict: 'ok',
      confidence: 'likely',
      reasons: [{ code: 'mx_lookup_failed' }],
    })
  })

  it('NXDOMAIN / no MX fail open', () => {
    expect(
      combine({
        ...base,
        evidence: [
          { signal: 'dns_status', leaning: 'neutral', strength: 'weak', status: 'nxdomain' },
        ],
      }),
    ).toMatchObject({ verdict: 'ok', confidence: 'likely', reasons: [{ code: 'nxdomain' }] })

    expect(
      combine({
        ...base,
        evidence: [
          { signal: 'dns_status', leaning: 'neutral', strength: 'weak', status: 'nodata' },
        ],
      }),
    ).toMatchObject({ verdict: 'ok', confidence: 'likely', reasons: [{ code: 'no_mx' }] })
  })
})
