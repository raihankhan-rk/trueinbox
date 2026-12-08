import { describe, expect, it } from 'vitest'
import { check, isDisposable } from '../src/index.js'
import { check as checkNode } from '../src/node.js'

describe('isDisposable (sync offline)', () => {
  it('flags known disposable domains', () => {
    expect(isDisposable('x@mailinator.com')).toBe(true)
    expect(isDisposable('x@10minutemail.com')).toBe(true)
    expect(isDisposable('x@guerrillamail.com')).toBe(true)
  })

  it('matches subdomains of listed disposable parents', () => {
    expect(isDisposable('x@a.b.mailinator.com')).toBe(true)
    expect(isDisposable('x@abc.dropmail.me')).toBe(true)
    expect(isDisposable('x@user.emlhub.com')).toBe(true)
    // Force-removed / non-listed parents must not flag children
    expect(isDisposable('andi@basil.nowhere.org')).toBe(false)
    expect(isDisposable('x@aep.e-mail.com')).toBe(false)
  })

  it('does not flag major providers', () => {
    expect(isDisposable('a@gmail.com')).toBe(false)
    expect(isDisposable('a+x@outlook.com')).toBe(false)
    expect(isDisposable('a@proton.me')).toBe(false)
    expect(isDisposable('a@mail.by')).toBe(false)
  })

  it('does not flag relays as disposable', () => {
    expect(isDisposable('x@privaterelay.appleid.com')).toBe(false)
    expect(isDisposable('x@mozmail.com')).toBe(false)
    expect(isDisposable('x@duck.com')).toBe(false)
    expect(isDisposable('x@addy.io')).toBe(false)
  })

  it('flags provider typos with isDisposable true', () => {
    expect(isDisposable('a@gmial.com')).toBe(true)
    expect(isDisposable('a@hotmial.com')).toBe(true)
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

  it('returns typo_domain reason for provider misspellings', async () => {
    const r = await check('x@gmial.com')
    expect(r.verdict).toBe('disposable')
    if (r.verdict === 'disposable') {
      expect(r.reasons[0]).toMatchObject({
        code: 'typo_domain',
        matched: 'gmial.com',
        suggests: 'gmail.com',
      })
    }
  })

  it('does not false-positive known legit domains from the accuracy eval', async () => {
    for (const email of [
      'sergey@mail.by',
      'user@express.net.ua',
      'user@infocom.zp.ua',
      'user@kd2.org',
      'user@gawab.com',
      'user@hotpop.com',
      'user@punkass.com',
      'andi@basil.nowhere.org',
      'x@manchmal.in-ulm.de',
      'x@aep.e-mail.com',
      'x@foo.usa.cc',
    ]) {
      const r = await check(email)
      expect(r.verdict).not.toBe('disposable')
    }
  })

  it('flags verified missed brands', async () => {
    for (const domain of [
      'temp-mail.io',
      'firstmail.ltd',
      'tempm.com',
      'getnada.net',
      'freedomainmail.com',
      'altaddress.org',
    ]) {
      const r = await check(`x@${domain}`)
      expect(r.verdict).toBe('disposable')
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
    await expect(check('x@brand-new-temp.example', { mx: true })).rejects.toThrow(
      /mxResolver|network\.dns|trueinbox\/node/,
    )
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

  it('flags mx.add5000.com burner infrastructure', async () => {
    const r = await check('x@rotating-generator-clone.test', {
      mx: true,
      mxResolver: async () => ['mx.add5000.com'],
    })
    expect(r.verdict).toBe('disposable')
    expect(r.confidence).toBe('likely')
  })

  it('MX-only hit via generator.email is disposable + likely (not certain)', async () => {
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

  it('emits nxdomain for ENOTFOUND resolver errors', async () => {
    const r = await check('x@nx.example', {
      mx: true,
      mxResolver: async () => {
        const err = new Error('ENOTFOUND') as Error & { code: string }
        err.code = 'ENOTFOUND'
        throw err
      },
    })
    expect(r).toMatchObject({
      verdict: 'ok',
      confidence: 'likely',
      reasons: [{ code: 'nxdomain' }],
    })
  })

  it('does not escalate DNS failures to disposable', async () => {
    const r = await check('x@dns-fail.example', {
      mx: true,
      mxResolver: async () => {
        throw new Error('SERVFAIL')
      },
    })
    expect(r.verdict).toBe('ok')
    expect(r.confidence).toBe('likely')
    expect(r.reasons[0]?.code).toBe('mx_lookup_failed')
  })

  it('does not report certain on merely-unmatched MX', async () => {
    const r = await check('x@legit-with-mx.example', {
      mx: true,
      mxResolver: async () => ['gmail-smtp-in.l.google.com'],
    })
    expect(r).toMatchObject({ verdict: 'ok', confidence: 'likely' })
  })

  it('honours mxTimeoutMs by failing open', async () => {
    const r = await check('x@slow.example', {
      mx: true,
      mxTimeoutMs: 20,
      mxResolver: async () => {
        await new Promise((resolve) => setTimeout(resolve, 200))
        return ['gmail-smtp-in.l.google.com']
      },
    })
    expect(r.verdict).toBe('ok')
    expect(r.confidence).toBe('likely')
    expect(r.reasons[0]?.code).toBe('mx_lookup_failed')
  })

  it('node entry wires a default resolver when mx:true', async () => {
    const r = await checkNode('x@gmail.com', {
      mx: true,
      mxResolver: async () => ['gmail-smtp-in.l.google.com'],
    })
    expect(r.verdict).toBe('ok')
  })
})
