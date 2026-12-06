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
  | { code: 'no_mx'; domain: string }
  | { code: 'nxdomain'; domain: string }
  | { code: 'mx_lookup_failed'; domain: string; detail?: string }

export type Confidence = 'certain' | 'likely'

interface BaseResult {
  email: string
  domain: string | null
  confidence: Confidence
  reasons: Reason[]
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
    Extract<Reason, { code: 'disposable_domain' | 'disposable_mx' | 'typo_domain' | 'no_mx' }>
  >
}

/** Looks like a normal mailbox provider / unknown domain. */
export interface OkResult extends BaseResult {
  verdict: 'ok'
  domain: string
  reasons: Array<
    Extract<Reason, { code: 'allowlisted' | 'no_mx' | 'nxdomain' | 'mx_lookup_failed' }>
  >
}

export type CheckResult = InvalidResult | RelayResult | DisposableResult | OkResult

/**
 * Resolve MX exchange hostnames for a domain (lowercase, no trailing dot).
 *
 * Contract for injected resolvers:
 * - Return the MX host list on success (may be empty → treated as no MX / NODATA).
 * - Throw an error with `code: 'ENOTFOUND'` (or `ENOTFOUND` in the message) for NXDOMAIN.
 * - Throw any other error for SERVFAIL / timeout / transport failure (fail-open).
 */
export type MxResolver = (domain: string) => Promise<string[]>

/** Default MX resolver timeout used by `trueinbox/node` and `check(..., { mx: true })`. */
export const DEFAULT_MX_TIMEOUT_MS = 2500

export interface CheckOptions {
  /**
   * When true, resolve MX records and match against known disposable mail hosts.
   * Requires a Node environment or an injected `mxResolver`.
   * Default: false (offline-only).
   */
  mx?: boolean
  /**
   * Injectable MX resolver for tests / edge adapters.
   * Receives the email domain; returns MX exchange hostnames (lowercase).
   */
  mxResolver?: MxResolver
  /**
   * Soft timeout for MX resolution in milliseconds.
   * When exceeded, the check fails open as `ok` / `likely` with `mx_lookup_failed`.
   * Default: 2500. Set `0` to disable.
   */
  mxTimeoutMs?: number
}

export interface DomainMatch {
  domain: string
  matched: string
}
