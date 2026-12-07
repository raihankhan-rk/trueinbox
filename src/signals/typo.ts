import { matchTypo } from '../datasets.js'
import type { Evidence, Signal } from '../types.js'

export const typoSignal: Signal = {
  id: 'typo',
  tier: 'offline',
  run(ctx): Evidence[] {
    const hit = matchTypo(ctx.domain, ctx.candidates)
    if (!hit) return []
    return [
      {
        signal: 'typo',
        leaning: 'disposable',
        strength: 'decisive',
        matched: hit.domain,
        ...(hit.suggests ? { suggests: hit.suggests } : {}),
      },
    ]
  },
}
