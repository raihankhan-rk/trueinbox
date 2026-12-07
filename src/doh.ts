import { check as baseCheck, isDisposable } from './check.js'
import { createDohDnsClient } from './dns/doh-client.js'
import type { CheckOptions, CheckResult, DnsClient, NetworkOptions } from './types.js'
import { DEFAULT_NETWORK_TIMEOUT_MS } from './types.js'

export const dohDnsClient: DnsClient = createDohDnsClient()

/**
 * `check` preset that uses DNS-over-HTTPS (Cloudflare) when `{ mx: true }`.
 * Suitable for edge runtimes / browsers that cannot use Node DNS.
 */
export async function check(input: unknown, options: CheckOptions = {}): Promise<CheckResult> {
  const network: NetworkOptions = {
    timeoutMs: options.network?.timeoutMs ?? options.mxTimeoutMs ?? DEFAULT_NETWORK_TIMEOUT_MS,
  }
  if (options.network?.dns) network.dns = options.network.dns
  else if (options.mx) network.dns = dohDnsClient

  return baseCheck(input, { ...options, network })
}

export { isDisposable, createDohDnsClient, DEFAULT_NETWORK_TIMEOUT_MS }
export type {
  CheckOptions,
  CheckResult,
  Confidence,
  DisposableResult,
  DnsClient,
  Evidence,
  InvalidResult,
  OkResult,
  Reason,
  RelayResult,
  SuspiciousResult,
} from './types.js'
