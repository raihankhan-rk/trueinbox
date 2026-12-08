import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'

describe('restored exclusive burner MX / IP (0.3.1)', () => {
  const cases: Array<{ label: string; hosts?: string[]; ips?: string[] }> = [
    { label: 'boomlify', hosts: ['mail.donthateanyone.com'] },
    { label: 'annnekkk', hosts: ['mail.annnekkk.com'] },
    { label: 'email-fake', hosts: ['email-fake.com'] },
    { label: 'tempr.email trashmailr', hosts: ['mx.trashmailr.com'] },
    {
      label: 'tempr.email custom infix',
      hosts: ['mx.trashmailr.com.customer-burner.example'],
    },
  ]

  for (const c of cases) {
    it(`catches ${c.label}`, async () => {
      const r = await check('u@never-listed-restored.test', {
        mx: true,
        mxResolver: async () => c.hosts!,
      })
      expect(r.verdict).toBe('disposable')
      expect(r.confidence).toBe('likely')
    })
  }

  it('smtp.dev MX alone is no longer exclusive (see smtp-dev-moderate tests)', async () => {
    // Unique domain: process DNS cache keys on domain, so reuse of
    // never-listed-restored.test would still see the earlier boomlify MX answer.
    const r = await check('u@never-listed-smtp-demote.test', {
      mx: true,
      mxResolver: async () => ['mx.smtp.dev'],
    })
    expect(r.verdict).not.toBe('disposable')
  })

  it('catches restored exclusive IP 159.195.62.192', async () => {
    const r = await check('u@never-listed-ip.test', {
      mx: true,
      network: {
        dns: {
          async mx() {
            return { status: 'ok' as const, hosts: ['mx.unique-burner.test'], priorities: [10] }
          },
          async a() {
            return { status: 'ok' as const, ips: ['159.195.62.192'] }
          },
        },
      },
    })
    expect(r.verdict).toBe('disposable')
  })

  it('catches restored exclusive IP 87.98.164.155', async () => {
    const r = await check('u@never-listed-ip2.test', {
      mx: true,
      network: {
        dns: {
          async mx() {
            return { status: 'ok' as const, hosts: ['mx.unique-burner2.test'], priorities: [10] }
          },
          async a() {
            return { status: 'ok' as const, ips: ['87.98.164.155'] }
          },
        },
      },
    })
    expect(r.verdict).toBe('disposable')
  })
})
