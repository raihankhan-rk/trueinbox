import { matchRelay } from '../datasets.js'
import type { Evidence, Signal } from '../types.js'

export const relaySignal: Signal = {
  id: 'relay',
  tier: 'offline',
  run(ctx): Evidence[] {
    const hit = matchRelay(ctx.candidates)
    if (!hit) return []
    return [
      {
        signal: 'relay',
        leaning: 'relay',
        strength: 'decisive',
        provider: hit.provider,
        matched: hit.matched,
      },
    ]
  },
}
