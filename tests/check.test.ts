import { describe, expect, it } from 'vitest'
import { check, isDisposable } from '../src/index.js'
import { check as checkNode } from '../src/node.js'

describe('isDisposable (sync offline)', () => {
  it('flags known disposable domains', () => {
    expect(isDisposable('x@mailinator.com')).toBe(true)
    expect(isDisposable('x@10minutemail.com')).toBe(true)
    expect(isDisposable('x@guerrillamail.com')).toBe(true)
  })

  it('matches subdomains of disposable domains', () => {
    expect(isDisposable('x@a.b.mailinator.com')).toBe(true)
  })

  it('does not flag major providers', () => {
    expect(isDisposable('a@gmail.com')).toBe(false)
    expect(isDisposable('a+x@outlook.com')).toBe(false)
    expect(isDisposable('a@proton.me')).toBe(false)
  })

  it('does not flag relays as disposable', () => {
    expect(isDisposable('x@privaterelay.appleid.com')).toBe(false)
    expect(isDisposable('x@mozmail.com')).toBe(false)
    expect(isDisposable('x@duck.com')).toBe(false)
    expect(isDisposable('x@addy.io')).toBe(false)
  })

  it('returns false for malformed input', () => {
    expect(isDisposable('')).toBe(false)
    expect(isDisposable('not-email')).toBe(false)
    expect(isDisposable(42)).toBe(false)
  })
})

describe('check (async offline)', () => {
  it('returns disposable with evidence', async () => {
    const r = await check('x@yopmail.com')
    expect(r.verdict).toBe('disposable')
    if (r.verdict === 'disposable') {
      expect(r.confidence).toBe('certain')
      expect(r.domain).toBe('yopmail.com')
      expect(r.reasons[0]).toMatchObject({
        code: 'disposable_domain',
        matched: 'yopmail.com',
      })
    }
  })

  it('classifies privacy relays as relay, never disposable', async () => {
    const cases = [
      ['a@privaterelay.appleid.com', 'Apple Hide My Email'],
      ['a@mozmail.com', 'Firefox Relay'],
      ['a@simplelogin.co', 'SimpleLogin'],
      ['a@anonaddy.me', 'addy.io'],
      ['a@duck.com', 'DuckDuckGo Email Protection'],
    ] as const

    for (const [email, provider] of cases) {
      const r = await check(email)
      expect(r.verdict).toBe('relay')
      if (r.verdict === 'relay') {
        expect(r.confidence).toBe('certain')
        expect(r.reasons[0]?.provider).toBe(provider)
      }
    }
  })

  it('allowlist takes precedence', async () => {
    const r = await check('dean@harvard.edu')
    expect(r).toMatchObject({
      verdict: 'ok',
      confidence: 'certain',
      reasons: [{ code: 'allowlisted' }],
    })
  })

  it('covers education and government suffixes', async () => {
    expect(await check('x@random-college.edu')).toMatchObject({ verdict: 'ok' })
    expect(await check('x@agency.gov')).toMatchObject({ verdict: 'ok' })
  })

  it('returns invalid for malformed input', async () => {
    const r = await check('@@@')
    expect(r.verdict).toBe('invalid')
    if (r.verdict === 'invalid') {
      expect(r.domain).toBeNull()
      expect(r.reasons[0]?.code).toBe('invalid_syntax')
    }
  })

  it('handles IDN domains without throwing', async () => {
    const r = await check('user@münchen.de')
    expect(r.verdict).toBe('ok')
    expect(r.domain).toBe('xn--mnchen-3ya.de')
  })
})

describe('MX layer', () => {
  it('requires a resolver on the offline entry', async () => {
    await expect(check('x@brand-new-temp.example', { mx: true })).rejects.toThrow(/mxResolver/)
  })

  it('flags domains whose MX points at known disposable hosts', async () => {
    const r = await check('x@brand-new-burner.xyz', {
      mx: true,
      mxResolver: async () => ['mail.guerrillamail.com'],
    })
    expect(r.verdict).toBe('disposable')
    if (r.verdict === 'disposable') {
      expect(r.confidence).toBe('likely')
      expect(r.reasons[0]).toMatchObject({
        code: 'disposable_mx',
        matched: 'mail.guerrillamail.com',
      })
    }
  })

  it('MX-only hit via generator.email is disposable + likely (not certain)', async () => {
    // Simulates a brand-new rotating domain hosted on generator.email infrastructure.
    const r = await check('x@never-seen-before-rotator.test', {
      mx: true,
      mxResolver: async () => ['generator.email'],
    })
    expect(r.verdict).toBe('disposable')
    expect(r.confidence).toBe('likely')
    if (r.verdict === 'disposable') {
      expect(r.reasons).toEqual([
        expect.objectContaining({
          code: 'disposable_mx',
          mxHost: 'generator.email',
          matched: 'generator.email',
        }),
      ])
    }
  })

  it('MX-only hit via emailnox.live (mohmal infra) is disposable + likely', async () => {
    const r = await check('x@fresh-mohmal-rotate.example', {
      mx: true,
      mxResolver: async () => ['mx1.emailnox.live', 'mx2.emailnox.live'],
    })
    expect(r.verdict).toBe('disposable')
    expect(r.confidence).toBe('likely')
  })

  it('treats no MX as a weak ok signal only', async () => {
    const r = await check('x@no-mx-here.example', {
      mx: true,
      mxResolver: async () => [],
    })
    expect(r).toMatchObject({
      verdict: 'ok',
      confidence: 'likely',
      reasons: [{ code: 'no_mx' }],
    })
  })

  it('does not escalate DNS failures to disposable', async () => {
    const r = await check('x@dns-fail.example', {
      mx: true,
      mxResolver: async () => {
        throw new Error('ENOTFOUND')
      },
    })
    expect(r).toMatchObject({ verdict: 'ok', confidence: 'likely' })
  })

  it('node entry wires a default resolver when mx:true', async () => {
    const r = await checkNode('x@gmail.com', {
      mx: true,
      mxResolver: async () => ['gmail-smtp-in.l.google.com'],
    })
    expect(r.verdict).toBe('ok')
  })
})
