import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'
import { matchLegacyMxHost, matchInfraMx } from '../../src/datasets.js'
import aksesDomains from '../../data/akses-domains.json'

describe('mail.akses.email custom-domain MX is moderate-only (0.4.0)', () => {
  it('hypothetical custom domain on mail.akses.email is not disposable', async () => {
    const r = await check('owner@customer-business.example', {
      mx: true,
      mxResolver: async () => ['mail.akses.email'],
    })
    expect(r.verdict).not.toBe('disposable')
    expect(r.verdict).toBe('ok')
  })

  it('never-listed domain with only mail.akses.email MX is not disposable', async () => {
    const r = await check('u@never-listed-akses-custom.test', {
      mx: true,
      mxResolver: async () => ['mail.akses.email'],
    })
    expect(r.verdict).not.toBe('disposable')
    expect(
      matchLegacyMxHost(['mail.akses.email'], [10], {
        emailDomain: 'never-listed-akses-custom.test',
      }),
    ).toMatchObject({ matched: 'mail.akses.email', strength: 'moderate' })
  })

  it('provider-own akses.email may still be strong via MX seed', () => {
    expect(
      matchLegacyMxHost(['mail.akses.email'], [10], { emailDomain: 'akses.email' }),
    ).toMatchObject({ strength: 'strong' })
  })

  it('public menu domains are on the static disposable list', async () => {
    const sample = (aksesDomains.domains as string[]).filter((d) => d !== 'akses.email').slice(0, 5)
    expect(sample.length).toBeGreaterThan(0)
    for (const domain of sample) {
      const r = await check(`x@${domain}`)
      expect(r.verdict).toBe('disposable')
      expect(r.confidence).toBe('certain')
    }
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

  it('infra cluster for mail.akses.email is non-exclusive / moderate for strangers', () => {
    expect(
      matchInfraMx(['mail.akses.email'], [10], { emailDomain: 'stranger.test' }),
    ).toMatchObject({
      matched: 'mail.akses.email',
      strength: 'moderate',
    })
  })
})
