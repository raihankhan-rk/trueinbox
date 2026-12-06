import { matchInfraIp, isSharedIp } from '../datasets.js'
import { resolveMx } from './infra-mx.js'
import type { Evidence, Signal } from '../types.js'

export const infraIpSignal: Signal = {
  id: 'infra_ip',
  tier: 'network',
  async run(ctx): Promise<Evidence[]> {
    // Only run if infra_mx did not already produce strong disposable evidence.
    if (
      ctx.prior.some(
        (e) => e.leaning === 'disposable' && (e.strength === 'strong' || e.strength === 'decisive'),
      )
    ) {
      return []
    }
    if (!ctx.dns) return []

    const mx = await resolveMx(ctx)
    if (mx.status !== 'ok' || !mx.hosts.length) return []

    const evidence: Evidence[] = []
    // Resolve A for up to 3 MX hosts under the shared budget.
    for (const host of mx.hosts.slice(0, 3)) {
      if (ctx.signal.aborted) break
      const cacheKey = `a:${host}`
      let ips: string[] = []
      const cached = await ctx.cache.get(cacheKey)
      if (
        cached &&
        typeof cached === 'object' &&
        Array.isArray((cached as { ips?: string[] }).ips)
      ) {
        ips = (cached as { ips: string[] }).ips
      } else {
        const result = await ctx.dns.a(host, ctx.signal)
        ips = result.ips
        const ttlMs = Math.min(300_000, Math.max(5_000, (result.ttl ?? 60) * 1000))
        void ctx.cache.set(cacheKey, { ips }, ttlMs)
      }

      for (const ip of ips) {
        if (isSharedIp(ip)) continue
        const hit = matchInfraIp(ip)
        if (hit) {
          evidence.push({
            signal: 'infra_ip',
            leaning: 'disposable',
            strength: hit.reviewed && hit.seen >= 3 ? 'strong' : 'moderate',
            ip,
            matched: hit.matched,
            cluster: hit.cluster,
            seen: hit.seen,
          })
          return evidence
        }
      }
    }
    return evidence
  },
}
