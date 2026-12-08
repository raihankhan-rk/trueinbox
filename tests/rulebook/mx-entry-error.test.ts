import { describe, expect, it } from 'vitest'
import { check } from '../../src/index.js'
import { check as checkDoh } from '../../src/doh.js'

describe('main entry MX guidance (0.4.0)', () => {
  it('throws an actionable error naming trueinbox/doh and trueinbox/node', async () => {
    await expect(check('x@example.com', { mx: true })).rejects.toThrow(/trueinbox\/doh/)
    await expect(check('x@example.com', { mx: true })).rejects.toThrow(/trueinbox\/node/)
    await expect(check('x@example.com', { mx: true })).rejects.toThrow(/0\.4\.0/)
  })

  it('trueinbox/doh catches a known burner with mx:true', async () => {
    const r = await checkDoh('user@mailinator.com', { mx: true })
    expect(r.verdict).toBe('disposable')
  })
})
