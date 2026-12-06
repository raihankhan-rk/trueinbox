export { check, isDisposable } from './check.js'
export { normalizeEmail, domainCandidates } from './normalize.js'
export { combine } from './pipeline/combine.js'
export { createMemoryCache } from './pipeline/cache.js'
export { DEFAULT_MX_TIMEOUT_MS, DEFAULT_NETWORK_TIMEOUT_MS } from './types.js'
export type {
  CacheStore,
  CheckOptions,
  CheckResult,
  Confidence,
  DisposableResult,
  DnsClient,
  DnsMxResult,
  DnsAResult,
  Evidence,
  InvalidResult,
  MxResolver,
  NetworkOptions,
  OkResult,
  Reason,
  RelayResult,
  Signal,
  SignalId,
  Strength,
  SuspiciousResult,
  Verdict,
} from './types.js'
