import { describe, expect, it } from 'vitest'
import { domainCandidates, normalizeEmail } from '../src/normalize.js'

describe('normalizeEmail', () => {
  it('trims and lowercases the domain', () => {
    const r = normalizeEmail('  User+Tag@Example.COM ')
    expect(r).toMatchObject({
      local: 'User+Tag',
      domain: 'example.com',
      email: 'User+Tag@example.com',
      registrableDomain: 'example.com',
    })
  })

  it('preserves plus-addressing in the local part', () => {
    const r = normalizeEmail('a+billing@gmail.com')
    expect(r).toMatchObject({ local: 'a+billing', domain: 'gmail.com' })
  })

  it('converts IDN domains to punycode', () => {
    const r = normalizeEmail('user@münchen.de')
    expect(r).toMatchObject({
      domain: 'xn--mnchen-3ya.de',
      registrableDomain: 'xn--mnchen-3ya.de',
    })
  })

  it('rejects empty / non-string / malformed input', () => {
    expect(normalizeEmail('')).toMatchObject({ code: 'invalid_syntax' })
    expect(normalizeEmail(null)).toMatchObject({ code: 'invalid_syntax' })
    expect(normalizeEmail('nope')).toMatchObject({ code: 'invalid_syntax' })
    expect(normalizeEmail('@x.com')).toMatchObject({ code: 'invalid_syntax' })
    expect(normalizeEmail('x@')).toMatchObject({ code: 'invalid_syntax' })
    expect(normalizeEmail('a@b@c.com')).toMatchObject({ code: 'invalid_syntax' })
  })

  it('rejects bare public suffixes', () => {
    expect(normalizeEmail('user@com')).toMatchObject({ code: 'invalid_syntax' })
    expect(normalizeEmail('user@co.uk')).toMatchObject({ code: 'invalid_syntax' })
  })

  it('accepts multi-label registrable domains', () => {
    const r = normalizeEmail('a@foo.co.uk')
    expect(r).toMatchObject({
      domain: 'foo.co.uk',
      registrableDomain: 'foo.co.uk',
    })
  })
})

describe('domainCandidates', () => {
  it('walks down to eTLD+1 and no further', () => {
    expect(domainCandidates('a.b.tempmail.com', 'tempmail.com')).toEqual([
      'a.b.tempmail.com',
      'b.tempmail.com',
      'tempmail.com',
    ])
  })

  it('handles single-label registrable domains', () => {
    expect(domainCandidates('example.com', 'example.com')).toEqual(['example.com'])
  })
})
