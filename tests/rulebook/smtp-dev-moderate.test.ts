import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'
import { matchLegacyMxHost } from '../../src/datasets.js'

describe('smtp.dev custom-domain MX is moderate-only (0.4.0)', () => {
  const falseAlarms = ['whiteinet.click', 'kompot69.ru', 'a3software.com']

  for (const domain of falseAlarms) {
    it(`${domain} with primary mx.smtp.dev is not disposable`, async () => {
      const r = await check(`user@${domain}`, {
        mx: true,
        mxResolver: async () => ['mx.smtp.dev'],
      })
      expect(r.verdict).not.toBe('disposable')
      expect(r.verdict).toBe('ok')
    })
  }

  it('bare mx.smtp.dev on an unknown domain cannot disposable alone', async () => {
    const r = await check('u@never-listed-smtp-dev.test', {
      mx: true,
      mxResolver: async () => ['mx.smtp.dev'],
    })
    expect(r.verdict).toBe('ok')
    expect(
      matchLegacyMxHost(['mx.smtp.dev'], [10], { emailDomain: 'never-listed-smtp-dev.test' }),
    ).toMatchObject({
      matched: 'mx.smtp.dev',
      strength: 'moderate',
    })
  })

  it('provider-own domain smtp.dev may still be strong via MX seed', () => {
    const hit = matchLegacyMxHost(['mx.smtp.dev'], [10], { emailDomain: 'smtp.dev' })
    expect(hit).toMatchObject({ matched: 'mx.smtp.dev', strength: 'strong' })
  })

  it('mx.smtp.dev.<customer> infix remains strong', async () => {
    const host = 'mx.smtp.dev.customer-burner.example'
    expect(
      matchLegacyMxHost([host], [10], { emailDomain: 'customer-burner.example' }),
    ).toMatchObject({
      strength: 'strong',
    })
    const r = await check('u@customer-burner.example', {
      mx: true,
      mxResolver: async () => [host],
    })
    expect(r.verdict).toBe('disposable')
    expect(r.confidence).toBe('likely')
  })

  it('known smtp.dev burners remain caught by the static disposable list', async () => {
    for (const domain of ['mail.tm', 'mail.gw']) {
      const r = await check(`x@${domain}`)
      expect(r.verdict).toBe('disposable')
      expect(r.confidence).toBe('certain')
      expect(r.reasons.some((x) => x.code === 'disposable_domain')).toBe(true)
    }
  })
})
