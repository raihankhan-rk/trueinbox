import { check as baseCheck, isDisposable } from './check.js'
import { createNodeDnsClient } from './dns/node-client.js'
import { adaptMxResolver } from './dns/adapt.js'
import type { CheckOptions, CheckResult, DnsClient, MxResolver, NetworkOptions } from './types.js'
import { DEFAULT_NETWORK_TIMEOUT_MS, DEFAULT_MX_TIMEOUT_MS } from './types.js'

export const nodeDnsClient: DnsClient = createNodeDnsClient()

/**
 * @deprecated Prefer `nodeDnsClient`. Legacy MX-only adapter for 0.2 call sites.
 */
export const nodeMxResolver: MxResolver = async (domain) => {
  const result = await nodeDnsClient.mx(domain)
  if (result.status === 'nxdomain') {
    const err = new Error('ENOTFOUND') as Error & { code: string }
    err.code = 'ENOTFOUND'
    throw err
  }
  if (result.status === 'error') {
    const err = new Error(result.detail ?? 'DNS error') as Error & { code: string }
    err.code = result.detail ?? 'ESERVFAIL'
    throw err
  }
  return result.hosts
}

/**
 * Same as `check` from the main entry, but when `{ mx: true }` is set,
 * uses Node's DNS client unless `network.dns` / `mxResolver` is injected.
 */
export async function check(input: unknown, options: CheckOptions = {}): Promise<CheckResult> {
  const network: NetworkOptions = {
    timeoutMs: options.network?.timeoutMs ?? options.mxTimeoutMs ?? DEFAULT_NETWORK_TIMEOUT_MS,
  }
  if (options.network?.dns) {
    network.dns = options.network.dns
  } else if (options.mx) {
    network.dns = options.mxResolver ? adaptMxResolver(options.mxResolver) : nodeDnsClient
  }

  return baseCheck(input, { ...options, network })
}

export { isDisposable, DEFAULT_MX_TIMEOUT_MS, DEFAULT_NETWORK_TIMEOUT_MS, createNodeDnsClient }
export type {
  CheckOptions,
  CheckResult,
  Confidence,
  DisposableResult,
  DnsClient,
  Evidence,
  InvalidResult,
  MxResolver,
  OkResult,
  Reason,
  RelayResult,
  SuspiciousResult,
  Signal,
  Strength,
} from './types.js'
