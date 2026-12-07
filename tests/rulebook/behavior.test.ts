import { describe, expect, it } from 'vitest'
import { check, isDisposable } from '../../src/index.js'
import { check as checkNode } from '../../src/node.js'

describe('behavior (public API)', () => {
  it('offline check matches 0.2 semantics for common cases', async () => {
    expect((await check('x@mailinator.com')).verdict).toBe('disposable')
    expect((await check('x@gmail.com')).verdict).toBe('ok')
    expect((await check('x@mozmail.com')).verdict).toBe('relay')
    expect((await check('x@gmial.com')).reasons[0]?.code).toBe('typo_domain')
    expect((await check('andi@basil.nowhere.org')).verdict).toBe('ok')
  })

  it('isDisposable stays list-only (no MX)', () => {
    expect(isDisposable('x@mailinator.com')).toBe(true)
    expect(isDisposable('x@never-seen-burner.test')).toBe(false)
  })

  it('MX fingerprint catch via add5000.com', async () => {
    const r = await check('x@brand-new-rotator.test', {
      mx: true,
      mxResolver: async () => ['mx.add5000.com'],
    })
    expect(r.verdict).toBe('disposable')
    expect(r.confidence).toBe('likely')
    expect(r.reasons[0]?.code).toBe('disposable_mx')
  })

  it('shared-provider MX (Google) does not flag', async () => {
    const r = await check('x@some-startup.example', {
      mx: true,
      mxResolver: async () => ['aspmx.l.google.com'],
    })
    expect(r.verdict).toBe('ok')
    expect(r.confidence).toBe('likely')
  })

  it('Spaceship forwarding exclusion does not flag', async () => {
    const r = await check('x@customer-domain.example', {
      mx: true,
      mxResolver: async () => ['efwd.spaceship.net'],
    })
    expect(r.verdict).toBe('ok')
  })

  it('unmatched MX is likely not certain', async () => {
    const r = await check('x@legit.example', {
      mx: true,
      mxResolver: async () => ['mail.example.org'],
    })
    expect(r).toMatchObject({ verdict: 'ok', confidence: 'likely' })
  })

  it('heuristics alone can yield suspicious but not disposable', async () => {
    const one = await check('x@random-thing.xyz', { heuristics: true })
    expect(one.verdict).not.toBe('disposable')

    const two = await check('x@a1b2c3d4e5f67890abcd.xyz', { heuristics: true })
    expect(two.verdict).toBe('suspicious')
  })

  it('SimpleLogin custom-domain MX classifies as relay', async () => {
    const r = await check('x@navy.com', {
      mx: true,
      mxResolver: async () => ['mx1.simplelogin.co'],
    })
    expect(r.verdict).toBe('relay')
    expect(r.confidence).toBe('certain')
  })

  it('loopback / reserved MX IPs never fingerprint-match', async () => {
    const r = await check('x@voila.fr', {
      mx: true,
      network: {
        dns: {
          async mx() {
            return { status: 'ok' as const, hosts: ['mail.voila.fr'] }
          },
          async a() {
            return { status: 'ok' as const, ips: ['127.0.0.1', '10.0.0.5'] }
          },
        },
      },
    })
    expect(r.verdict).toBe('ok')
  })

  it('node entry wires DNS by default', async () => {
    const r = await checkNode('x@gmail.com', {
      mx: true,
      network: {
        dns: {
          async mx() {
            return { status: 'ok' as const, hosts: ['gmail-smtp-in.l.google.com'] }
          },
          async a() {
            return { status: 'ok' as const, ips: ['142.250.1.1'] }
          },
        },
      },
    })
    expect(r.verdict).toBe('ok')
  })

  it('exposes evidence trail on results', async () => {
    const r = await check('x@yopmail.com')
    expect(r.evidence?.length).toBeGreaterThan(0)
    expect(r.dataVersion).toBeTruthy()
  })
})
