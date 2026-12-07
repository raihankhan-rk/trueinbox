import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isDisposable, check } from '../../src/index.js'

interface Fixture {
  minRecall: number
  domains: Array<{ domain: string; parent: string }>
}

describe('subdomain / parent-walk recall regression', () => {
  it('recovers 0.1.0 parent-walk hits for listed disposable parents', async () => {
    const path = join(process.cwd(), 'eval/corpora/subdomain-recall.json')
    expect(existsSync(path)).toBe(true)
    const fixture = JSON.parse(readFileSync(path, 'utf8')) as Fixture
    expect(fixture.domains.length).toBeGreaterThan(100)

    let hits = 0
    for (const entry of fixture.domains) {
      if (isDisposable(`u@${entry.domain}`)) hits++
    }
    const recall = hits / fixture.domains.length
    expect(recall).toBeGreaterThanOrEqual(fixture.minRecall)

    // Allowlisted child of a listed parent must still win via allowlist.
    const r = await check('student@mail.google.com')
    expect(r.verdict).toBe('ok')
  })
})
