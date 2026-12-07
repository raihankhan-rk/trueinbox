import { matchAllowlist } from '../datasets.js'
import type { Evidence, Signal } from '../types.js'

export const allowlistSignal: Signal = {
  id: 'allowlist',
  tier: 'offline',
  run(ctx): Evidence[] {
    const hit = matchAllowlist(ctx.candidates, ctx.domain)
    if (!hit) return []
    return [{ signal: 'allowlist', leaning: 'legit', strength: 'decisive', matched: hit }]
  },
}
