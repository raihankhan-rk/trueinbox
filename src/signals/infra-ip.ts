import { matchInfraIp, isSharedIp, isReservedIp } from '../datasets.js'
import { resolveMx } from './infra-mx.js'
import type { Evidence, Signal } from '../types.js'

export const infraIpSignal: Signal = {
  id: 'infra_ip',
  tier: 'network',
  async run(ctx): Promise<Evidence[]> {
    if (
      ctx.prior.some(
        (e) =>
          (e.leaning === 'disposable' && (e.strength === 'strong' || e.strength === 'decisive')) ||
          (e.leaning === 'relay' && e.strength === 'decisive'),
      )
    ) {
      return []
    }
    if (!ctx.dns) return []

    const mx = await resolveMx(ctx)
    if (mx.status !== 'ok' || !mx.hosts.length) return []

    const hosts = mx.hosts.slice(0, 3)
    // Parallel A lookups under the shared AbortSignal / budget.
    const settled = await Promise.all(
      hosts.map(async (host) => {
        if (ctx.signal.aborted) return [] as string[]
        const cacheKey = `a:${host}`
        const cached = await ctx.cache.get(cacheKey)
        if (
          cached &&
          typeof cached === 'object' &&
          Array.isArray((cached as { ips?: string[] }).ips)
        ) {
          return (cached as { ips: string[] }).ips
        }
        try {
          const result = await ctx.dns!.a(host, ctx.signal)
          const ips = result.ips.filter((ip) => !isReservedIp(ip))
          const ttlMs =
            result.status === 'ok'
              ? Math.min(300_000, Math.max(5_000, (result.ttl ?? 60) * 1000))
              : 300_000 // negative cache ~5 min
          void ctx.cache.set(cacheKey, { ips, status: result.status }, ttlMs)
          return ips
        } catch {
          void ctx.cache.set(cacheKey, { ips: [], status: 'error' }, 300_000)
          return []
        }
      }),
    )

    for (const ips of settled) {
      for (const ip of ips) {
        if (isReservedIp(ip) || isSharedIp(ip)) continue
        const hit = matchInfraIp(ip)
        if (hit) {
          return [
            {
              signal: 'infra_ip',
              leaning: 'disposable',
              strength: hit.exclusive && hit.reviewed ? 'strong' : 'moderate',
              ip,
              matched: hit.matched,
              cluster: hit.cluster,
              seen: hit.seen,
            },
          ]
        }
      }
    }
    return []
  },
}
