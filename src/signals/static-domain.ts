import { matchDisposable } from '../datasets.js'
import type { Evidence, Signal } from '../types.js'

export const staticDomainSignal: Signal = {
  id: 'static_domain',
  tier: 'offline',
  run(ctx): Evidence[] {
    const hit = matchDisposable(ctx.domain, ctx.candidates)
    if (!hit) return []
    return [
      {
        signal: 'static_domain',
        leaning: 'disposable',
        strength: 'decisive',
        matched: hit,
        source: 'disposable.json',
      },
    ]
  },
}
