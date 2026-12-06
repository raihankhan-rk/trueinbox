import { resolveMx } from 'node:dns/promises'
import { check as baseCheck, isDisposable } from './check.js'
import type { CheckOptions, CheckResult, MxResolver } from './types.js'

/**
 * Default Node MX resolver using dns.promises.resolveMx.
 */
export const nodeMxResolver: MxResolver = async (domain) => {
  const records = await resolveMx(domain)
  return records.sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase())
}

/**
 * Same as `check` from the main entry, but when `{ mx: true }` is set,
 * uses Node's DNS resolver unless `mxResolver` is injected.
 */
export async function check(input: unknown, options: CheckOptions = {}): Promise<CheckResult> {
  if (options.mx && !options.mxResolver) {
    return baseCheck(input, { ...options, mxResolver: nodeMxResolver })
  }
  return baseCheck(input, options)
}

export { isDisposable }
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
