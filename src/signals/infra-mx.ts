import { matchInfraMx, matchLegacyMxHost, isSharedMx } from '../datasets.js'
import type { DnsMxResult, Evidence, Signal, SignalContext } from '../types.js'

const MEMO_KEY = 'dns:mx'

async function resolveMx(ctx: SignalContext): Promise<DnsMxResult> {
  const existing = ctx.memo.get(MEMO_KEY) as Promise<DnsMxResult> | undefined
  if (existing) return existing
  if (!ctx.dns) {
    const empty: DnsMxResult = { status: 'error', hosts: [], detail: 'no_dns_client' }
    return empty
  }
  const cacheKey = `mx:${ctx.domain}`
  const cached = await ctx.cache.get(cacheKey)
  if (cached && typeof cached === 'object') {
    return cached as DnsMxResult
  }
  const pending = ctx.dns.mx(ctx.domain, ctx.signal).then((result) => {
    // Positive + negative caching (errors / nodata / nxdomain).
    const baseTtl =
      result.status === 'ok'
        ? Math.min(300_000, Math.max(5_000, (result.ttl ?? 60) * 1000))
        : 30_000
    void ctx.cache.set(cacheKey, result, baseTtl)
    return result
  })
  ctx.memo.set(MEMO_KEY, pending)
  return pending
}

export const infraMxSignal: Signal = {
  id: 'infra_mx',
  tier: 'network',
  async run(ctx): Promise<Evidence[]> {
    // Skip if relay MX already decided.
    if (ctx.prior.some((e) => e.leaning === 'relay' && e.strength === 'decisive')) return []

    const mx = await resolveMx(ctx)
    if (mx.status === 'nxdomain') {
      return [{ signal: 'dns_status', leaning: 'neutral', strength: 'weak', status: 'nxdomain' }]
    }
    if (mx.status === 'nodata') {
      return [{ signal: 'dns_status', leaning: 'neutral', strength: 'weak', status: 'nodata' }]
    }
    if (mx.status === 'error') {
      return [
        {
          signal: 'dns_status',
          leaning: 'neutral',
          strength: 'weak',
          status: 'error',
          ...(mx.detail ? { detail: mx.detail } : {}),
        },
      ]
    }

    const hosts = mx.hosts.filter((h) => !isSharedMx(h))
    if (!hosts.length) {
      return [{ signal: 'dns_status', leaning: 'neutral', strength: 'weak', status: 'ok' }]
    }

    // Curated mx-hosts seed = exclusive/strong by policy (after shared-mx filter).
    const legacy = matchLegacyMxHost(hosts)
    if (legacy) {
      return [
        {
          signal: 'infra_mx',
          leaning: 'disposable',
          strength: 'strong',
          mxHost: legacy.mxHost,
          matched: legacy.matched,
          cluster: legacy.matched,
          seen: 999,
          exclusive: true,
        },
      ]
    }

    const clustered = matchInfraMx(hosts)
    if (clustered) {
      return [
        {
          signal: 'infra_mx',
          leaning: 'disposable',
          strength: clustered.exclusive ? 'strong' : 'moderate',
          mxHost: clustered.mxHost,
          matched: clustered.matched,
          cluster: clustered.cluster,
          seen: clustered.seen,
          exclusive: clustered.exclusive,
        },
      ]
    }

    return [{ signal: 'dns_status', leaning: 'neutral', strength: 'weak', status: 'ok' }]
  },
}

/** Exported for infra_ip / relay_mx to reuse the same MX answer. */
export { resolveMx, MEMO_KEY as MX_MEMO_KEY }
