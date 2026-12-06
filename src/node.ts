import { resolveMx } from 'node:dns/promises'
import { check as baseCheck, isDisposable } from './check.js'
import type { CheckOptions, CheckResult, MxResolver } from './types.js'
import { DEFAULT_MX_TIMEOUT_MS } from './types.js'

/**
 * Default Node MX resolver using dns.promises.resolveMx.
 * NXDOMAIN surfaces as ENOTFOUND (mapped to reason `nxdomain` by `check`).
 * Domains with no MX records resolve to an empty list (reason `no_mx`).
 */
export const nodeMxResolver: MxResolver = async (domain) => {
  try {
    const records = await resolveMx(domain)
    return records.sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase())
  } catch (err) {
    // Node returns ENODATA / ENOTFOUND interchangeably across versions for
    // "name exists but has no MX". Prefer empty list (no_mx) when the
    // authoritative answer is NODATA; keep ENOTFOUND for true NXDOMAIN.
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : ''
    if (code === 'ENODATA' || code === 'EDNS') return []
    throw err
  }
}

/**
 * Same as `check` from the main entry, but when `{ mx: true }` is set,
 * uses Node's DNS resolver unless `mxResolver` is injected.
 * Applies `mxTimeoutMs` (default 2500) around the resolver.
 */
export async function check(input: unknown, options: CheckOptions = {}): Promise<CheckResult> {
  const withDefaults: CheckOptions = {
    mxTimeoutMs: DEFAULT_MX_TIMEOUT_MS,
    ...options,
  }
  if (withDefaults.mx && !withDefaults.mxResolver) {
    return baseCheck(input, { ...withDefaults, mxResolver: nodeMxResolver })
  }
  return baseCheck(input, withDefaults)
}

export { isDisposable, DEFAULT_MX_TIMEOUT_MS }
export type {
  CheckOptions,
  CheckResult,
  Confidence,
  DisposableResult,
  InvalidResult,
  MxResolver,
  OkResult,
  Reason,
  RelayResult,
} from './types.js'
