import { describe, expect, it } from 'vitest'
import {
  allowlistDomains,
  disposableDomains,
  matchAllowlist,
  matchDomainSet,
  matchMxHost,
  matchRelay,
  relayByDomain,
} from '../src/datasets.js'
import { domainCandidates } from '../src/normalize.js'

describe('dataset integrity', () => {
  it('has non-empty curated sets', () => {
    expect(disposableDomains.size).toBeGreaterThan(1000)
    expect(allowlistDomains.size).toBeGreaterThan(20)
    expect(relayByDomain.size).toBeGreaterThan(5)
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
  it('matches parent disposable domains', () => {
    const c = domainCandidates('a.b.mailinator.com', 'mailinator.com')
    expect(matchDomainSet(c, disposableDomains)).toBe('mailinator.com')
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

  it('matches MX hosts by parent label', () => {
    expect(matchMxHost(['mx1.mail.guerrillamail.com'])).toEqual({
      mxHost: 'mx1.mail.guerrillamail.com',
      matched: 'mail.guerrillamail.com',
    })
    expect(matchMxHost(['custom.mx.yopmail.com'])).toEqual({
      mxHost: 'custom.mx.yopmail.com',
      matched: 'mx.yopmail.com',
    })
  })
})
