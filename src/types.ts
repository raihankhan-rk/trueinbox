/**
 * Evidence explaining a verdict. Reasons are structured so callers can
 * set policy without parsing free-text messages.
 */
export type Reason =
  | { code: 'invalid_syntax'; message: string }
  | { code: 'allowlisted'; domain: string }
  | { code: 'disposable_domain'; domain: string; matched: string }
  | { code: 'typo_domain'; domain: string; matched: string; suggests?: string }
  | { code: 'relay_domain'; domain: string; matched: string; provider: string }
  | { code: 'disposable_mx'; domain: string; mxHost: string; matched: string }
  | { code: 'disposable_mx_ip'; domain: string; ip: string; matched: string }
  | { code: 'no_mx'; domain: string }
  | { code: 'nxdomain'; domain: string }
  | { code: 'mx_lookup_failed'; domain: string; detail?: string }
  | { code: 'suspicious_signals'; detail: string }
  | { code: 'degraded'; detail: string }

export type Confidence = 'certain' | 'likely'

export type Verdict = 'ok' | 'disposable' | 'relay' | 'invalid' | 'suspicious'

interface BaseResult {
  email: string
  domain: string | null
  confidence: Confidence
  reasons: Reason[]
  /** Full evidence trail from the signal pipeline (0.3.0+). */
  evidence?: Evidence[]
  /** Bundled data version string for debugging. */
  dataVersion?: string
}

/** Malformed / unparseable input. Never conflated with disposable. */
export interface InvalidResult extends BaseResult {
  verdict: 'invalid'
  domain: null
  confidence: 'certain'
  reasons: Array<Extract<Reason, { code: 'invalid_syntax' }>>
}

/** Domain is a known privacy relay (Apple HME, Firefox Relay, etc.). */
export interface RelayResult extends BaseResult {
  verdict: 'relay'
  domain: string
  confidence: 'certain'
  reasons: Array<Extract<Reason, { code: 'relay_domain' }>>
}

/** Domain (or its MX) matched curated disposable infrastructure. */
export interface DisposableResult extends BaseResult {
  verdict: 'disposable'
  domain: string
  reasons: Array<
    Extract<
      Reason,
      {
        code: 'disposable_domain' | 'disposable_mx' | 'disposable_mx_ip' | 'typo_domain' | 'no_mx'
      }
    >
  >
}

/**
 * Weak corroborating signals only — never disposable on their own.
 * Callers should challenge (CAPTCHA / extra verification), not hard-block.
 */
export interface SuspiciousResult extends BaseResult {
  verdict: 'suspicious'
  domain: string
  confidence: 'likely'
  reasons: Array<Extract<Reason, { code: 'suspicious_signals' | 'degraded' }>>
}

/** Looks like a normal mailbox provider / unknown domain. */
export interface OkResult extends BaseResult {
  verdict: 'ok'
  domain: string
  reasons: Array<
    Extract<
      Reason,
      { code: 'allowlisted' | 'no_mx' | 'nxdomain' | 'mx_lookup_failed' | 'degraded' }
    >
  >
}

export type CheckResult =
  InvalidResult | RelayResult | DisposableResult | SuspiciousResult | OkResult

/* -------------------------------------------------------------------------- */
/* Signal / evidence model (0.3.0)                                            */
/* -------------------------------------------------------------------------- */

export type SignalId =
  | 'syntax'
  | 'allowlist'
  | 'relay'
  | 'typo'
  | 'static_domain'
  | 'infra_mx'
  | 'infra_ip'
  | 'tld_prior'
  | 'lexical'
  | 'mail_auth'
  | 'rdap_age'
  | 'feed'
  | 'dns_status'

export type Strength = 'decisive' | 'strong' | 'moderate' | 'weak'
export type Leaning = 'disposable' | 'legit' | 'relay' | 'invalid' | 'neutral'

export type Evidence =
  | {
      signal: 'static_domain'
      leaning: 'disposable'
      strength: 'decisive'
      matched: string
      source: string
    }
  | {
      signal: 'typo'
      leaning: 'disposable'
      strength: 'decisive'
      matched: string
      suggests?: string
    }
  | {
      signal: 'infra_mx'
      leaning: 'disposable'
      strength: 'strong' | 'moderate'
      mxHost: string
      matched: string
      cluster: string
      seen: number
      exclusive?: boolean
    }
  | {
      signal: 'infra_ip'
      leaning: 'disposable'
      strength: 'strong' | 'moderate'
      ip: string
      matched: string
      cluster: string
      seen: number
    }
  | {
      signal: 'rdap_age'
      leaning: 'disposable'
      strength: 'weak'
      ageDays: number
    }
  | {
      signal: 'tld_prior' | 'lexical' | 'mail_auth'
      leaning: 'disposable'
      strength: 'weak'
      detail: string
    }
  | {
      signal: 'allowlist'
      leaning: 'legit'
      strength: 'decisive'
      matched: string
    }
  | {
      signal: 'relay'
      leaning: 'relay'
      strength: 'decisive'
      provider: string
      matched: string
    }
  | {
      signal: 'feed'
      leaning: 'disposable' | 'legit'
      strength: 'strong' | 'moderate'
      feedVersion: string
      detail?: string
    }
  | {
      signal: 'dns_status'
      leaning: 'neutral'
      strength: 'weak'
      status: 'nxdomain' | 'nodata' | 'error' | 'ok'
      detail?: string
    }
  | {
      signal: 'syntax'
      leaning: 'invalid'
      strength: 'decisive'
      message: string
    }

export type DnsMxStatus = 'ok' | 'nodata' | 'nxdomain' | 'error'

export interface DnsMxResult {
  status: DnsMxStatus
  /** MX exchange hosts, sorted by ascending preference (primary first). */
  hosts: string[]
  /** Parallel preference values for `hosts` when known (same order). */
  priorities?: number[]
  ttl?: number
  detail?: string
  /** SOA minimum / negative TTL hint in seconds when the resolver provides one. */
  negativeTtl?: number
}

export interface DnsAResult {
  status: 'ok' | 'nodata' | 'nxdomain' | 'error'
  ips: string[]
  ttl?: number
  detail?: string
  /** SOA minimum / negative TTL hint in seconds when the resolver provides one. */
  negativeTtl?: number
}

/**
 * Injectable DNS client used by network signals.
 * Implementations: Node (`trueinbox/node`), DoH (`trueinbox/doh`), or custom.
 */
export interface DnsClient {
  mx(domain: string, signal?: AbortSignal): Promise<DnsMxResult>
  a(host: string, signal?: AbortSignal): Promise<DnsAResult>
}

/** Legacy MX resolver contract (0.1/0.2). Still accepted via CheckOptions.mxResolver. */
export type MxResolver = (domain: string) => Promise<string[]>

/** Default per-check network budget (total). */
export const DEFAULT_NETWORK_TIMEOUT_MS = 1500

/**
 * @deprecated Prefer `network.timeoutMs`. Kept as the 0.2.0 default alias
 * when only `mxTimeoutMs` is set without `network`.
 */
export const DEFAULT_MX_TIMEOUT_MS = DEFAULT_NETWORK_TIMEOUT_MS

export interface NetworkOptions {
  dns?: DnsClient
  /** Total time budget for all network signals in this check. Default 1500. */
  timeoutMs?: number
}

export interface CacheStore {
  get(key: string): Promise<unknown | undefined> | unknown | undefined
  set(key: string, value: unknown, ttlMs: number): Promise<void> | void
}

export interface CheckOptions {
  /**
   * When true, enable infrastructure (MX host / MX IP) signals.
   * Requires a DnsClient (`trueinbox/node`, `trueinbox/doh`, `network.dns`,
   * or legacy `mxResolver`).
   * Default: false (offline-only).
   */
  mx?: boolean
  /**
   * @deprecated Prefer `network.dns`. Legacy injectable MX host resolver.
   */
  mxResolver?: MxResolver
  /**
   * @deprecated Prefer `network.timeoutMs`. Soft timeout for MX resolution.
   */
  mxTimeoutMs?: number
  /** Network / DNS configuration for 0.3.0+. */
  network?: NetworkOptions
  /**
   * Enable weak heuristic signals (TLD prior, etc.). Can at most yield
   * `suspicious`, never `disposable` alone.
   */
  heuristics?: boolean
  /** Escape hatch: replace or extend the default signal list. */
  signals?: Signal[]
  /** Optional shared cache for DNS answers across checks. */
  cache?: CacheStore
}

export interface DomainMatch {
  domain: string
  matched: string
}

export interface SignalContext {
  email: string
  domain: string
  registrable: string
  candidates: string[]
  /** Present for network signals when `mx: true`. */
  dns?: DnsClient | undefined
  cache: CacheStore
  signal: AbortSignal
  prior: ReadonlyArray<Evidence>
  memo: Map<string, Promise<unknown>>
}

export interface Signal {
  id: SignalId
  tier: 'offline' | 'network' | 'remote'
  run(ctx: SignalContext): Evidence[] | Promise<Evidence[]>
}
