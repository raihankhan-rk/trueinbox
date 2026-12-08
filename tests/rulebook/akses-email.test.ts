import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'
import { matchLegacyMxHost, matchInfraMx } from '../../src/datasets.js'

describe('mail.akses.email exclusive burner MX (0.4.0)', () => {
  it('flags never-listed domains whose primary MX is mail.akses.email', async () => {
    const r = await check('u@never-listed-akses.test', {
      mx: true,
      mxResolver: async () => ['mail.akses.email'],
    })
    expect(r.verdict).toBe('disposable')
    expect(r.confidence).toBe('likely')
    expect(r.reasons.some((x) => x.code === 'disposable_mx')).toBe(true)
  })

  it('matches as a strong legacy seed and exclusive infra cluster', () => {
    expect(matchLegacyMxHost(['mail.akses.email'], [10])).toMatchObject({
      matched: 'mail.akses.email',
      strength: 'strong',
    })
    expect(matchInfraMx(['mail.akses.email'], [10])).toMatchObject({
      matched: 'mail.akses.email',
      exclusive: true,
      strength: 'strong',
    })
  })

  it('does not treat Cloudflare email routing as akses fingerprint', async () => {
    const r = await check('u@random-cloudflare-routed.test', {
      mx: true,
      mxResolver: async () => [
        'route1.mx.cloudflare.net',
        'route2.mx.cloudflare.net',
        'route3.mx.cloudflare.net',
      ],
    })
    expect(r.verdict).not.toBe('disposable')
  })

  it('does not parent-match bare akses.email (Cloudflare-fronted provider domain)', () => {
    // Seed is exact host mail.akses.email only — not the akses.email parent.
    expect(matchLegacyMxHost(['something.akses.email'], [10])).toBeNull()
    expect(matchInfraMx(['something.akses.email'], [10])).toBeNull()
  })
})
