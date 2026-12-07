import { describe, expect, it } from 'vitest'
import {
  allowlistDomains,
  disposableDomains,
  matchAllowlist,
  matchDisposable,
  matchDomainSet,
  matchMxHost,
  matchRelay,
  matchTypo,
  relayByDomain,
  wildcardDisposableParents,
} from '../src/datasets.js'
import { domainCandidates } from '../src/normalize.js'

describe('dataset integrity', () => {
  it('has non-empty curated sets', () => {
    expect(disposableDomains.size).toBeGreaterThan(1000)
    expect(allowlistDomains.size).toBeGreaterThan(20)
    expect(relayByDomain.size).toBeGreaterThan(5)
    expect(wildcardDisposableParents.size).toBeGreaterThan(5)
  })

  it('has no allowlist ∩ disposable overlap', () => {
    for (const d of allowlistDomains) {
      expect(disposableDomains.has(d)).toBe(false)
    }
  })

  it('has no relay ∩ disposable overlap', () => {
    for (const d of relayByDomain.keys()) {
      expect(disposableDomains.has(d)).toBe(false)
    }
  })
})

describe('matching helpers', () => {
  it('matches wildcard disposable parents for subdomains', () => {
    const c = domainCandidates('a.b.mailinator.com', 'mailinator.com')
    expect(matchDisposable('a.b.mailinator.com', c)).toBe('mailinator.com')
  })

  it('parent-matches listed disposable parents (0.1.0 behaviour)', () => {
    const c = domainCandidates('abc.dropmail.me', 'dropmail.me')
    expect(matchDisposable('abc.dropmail.me', c)).toBe('dropmail.me')
  })

  it('does not parent-match force-removed / non-listed parents', () => {
    const c = domainCandidates('basil.nowhere.org', 'nowhere.org')
    expect(matchDisposable('basil.nowhere.org', c)).toBeNull()
    expect(matchDomainSet(c, disposableDomains)).toBeNull()
  })

  it('matches typos', () => {
    expect(matchTypo('gmial.com', ['gmial.com'])).toEqual({
      domain: 'gmial.com',
      suggests: 'gmail.com',
    })
  })

  it('matches allowlist suffixes like edu', () => {
    expect(matchAllowlist(['somecollege.edu'], 'somecollege.edu')).toBe('edu')
  })

  it('matches relay providers', () => {
    expect(matchRelay(['privaterelay.appleid.com'])).toEqual({
      matched: 'privaterelay.appleid.com',
      provider: 'Apple Hide My Email',
    })
  })

  it('matches MX hosts by parent label including add5000.com', () => {
    expect(matchMxHost(['mx1.mail.guerrillamail.com'])).toEqual({
      mxHost: 'mx1.mail.guerrillamail.com',
      matched: 'mail.guerrillamail.com',
    })
    expect(matchMxHost(['custom.mx.yopmail.com'])).toEqual({
      mxHost: 'custom.mx.yopmail.com',
      matched: 'mx.yopmail.com',
    })
    expect(matchMxHost(['mx.add5000.com'])).toEqual({
      mxHost: 'mx.add5000.com',
      matched: 'add5000.com',
    })
    expect(matchMxHost(['mail.wabblywabble.com'])).toEqual({
      mxHost: 'mail.wabblywabble.com',
      matched: 'wabblywabble.com',
    })
  })
})
