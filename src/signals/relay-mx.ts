import { matchRelayMx } from '../datasets.js'
import { resolveMx } from './infra-mx.js'
import type { Evidence, Signal } from '../types.js'

/**
 * Privacy-relay custom domains (SimpleLogin, addy.io, …) whose MX points at
 * known relay infrastructure. Decisive relay — never disposable.
 */
export const relayMxSignal: Signal = {
  id: 'relay',
  tier: 'network',
  async run(ctx): Promise<Evidence[]> {
    const mx = await resolveMx(ctx)
    if (mx.status !== 'ok' || !mx.hosts.length) return []
    const hit = matchRelayMx(mx.hosts)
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
