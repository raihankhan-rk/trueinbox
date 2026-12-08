import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'
import { matchLegacyMxHost } from '../../src/datasets.js'

describe('primary-MX seed matching', () => {
  it('pnm.ac.id: Google primary + freedomainmail backup → ok (not disposable)', async () => {
    const r = await check('info@pnm.ac.id', {
      mx: true,
      mxResolver: async () => [
        'aspmx.l.google.com',
        'alt1.aspmx.l.google.com',
        'alt2.aspmx.l.google.com',
        'alt3.aspmx.l.google.com',
        'alt4.aspmx.l.google.com',
        'mx.freedomainmail.com',
      ],
    })
    expect(r.verdict).toBe('ok')
    expect(r.verdict).not.toBe('disposable')
  })

  it('seed as sole/primary MX remains strong disposable', async () => {
    const r = await check('x@brand-new-rotator.test', {
      mx: true,
      mxResolver: async () => ['mx.add5000.com'],
    })
    expect(r).toMatchObject({ verdict: 'disposable', confidence: 'likely' })
  })

  it('matchLegacyMxHost downgrades backup seed behind mainstream primary', () => {
    const hit = matchLegacyMxHost(
      ['aspmx.l.google.com', 'alt1.aspmx.l.google.com', 'mx.freedomainmail.com'],
      [1, 5, 10],
    )
    expect(hit).not.toBeNull()
    expect(hit!.matched).toBe('freedomainmail.com')
    expect(hit!.strength).toBe('moderate')
  })

  it('matchLegacyMxHost keeps seed strong when it is primary', () => {
    const hit = matchLegacyMxHost(['mx.freedomainmail.com', 'aspmx.l.google.com'], [1, 10])
    expect(hit!.strength).toBe('strong')
  })
})
