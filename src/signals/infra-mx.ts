import { matchInfraMx, matchLegacyMxHost } from '../datasets.js'
import type { DnsMxResult, Evidence, Signal, SignalContext } from '../types.js'

const MEMO_KEY = 'dns:mx'
/** Negative cache TTL for NODATA / NXDOMAIN / error (ms). ~5 minutes. */
export const NEGATIVE_DNS_TTL_MS = 300_000

function cacheTtlMs(result: DnsMxResult): number {
  if (result.status === 'ok') {
    return Math.min(300_000, Math.max(5_000, (result.ttl ?? 60) * 1000))
  }
  const negSec = result.negativeTtl
  if (typeof negSec === 'number' && Number.isFinite(negSec) && negSec > 0) {
    return Math.min(600_000, Math.max(60_000, negSec * 1000))
  }
  return NEGATIVE_DNS_TTL_MS
}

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
    void ctx.cache.set(cacheKey, result, cacheTtlMs(result))
    return result
  })
  ctx.memo.set(MEMO_KEY, pending)
  return pending
}

export const infraMxSignal: Signal = {
  id: 'infra_mx',
  tier: 'network',
  async run(ctx): Promise<Evidence[]> {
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

    // Seed / pattern match against the *full* preference-ordered host list
    // (before shared filtering) so a Google primary + burner backup is visible.
    const matchOpts = { emailDomain: ctx.domain }
    const legacy = matchLegacyMxHost(mx.hosts, mx.priorities, matchOpts)
    if (legacy) {
      return [
        {
          signal: 'infra_mx',
          leaning: 'disposable',
          strength: legacy.strength,
          mxHost: legacy.mxHost,
          matched: legacy.matched,
          cluster: legacy.matched,
          seen: 999,
          exclusive: legacy.strength === 'strong',
        },
      ]
    }

    const clustered = matchInfraMx(mx.hosts, mx.priorities, matchOpts)
    if (clustered) {
      return [
        {
          signal: 'infra_mx',
          leaning: 'disposable',
          strength: clustered.strength,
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
