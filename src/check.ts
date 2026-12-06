import { domainCandidates, normalizeEmail } from './normalize.js'
import { matchAllowlist, matchDisposable, matchRelay, matchTypo } from './datasets.js'
import { runPipeline } from './pipeline/run.js'
import type { CheckOptions, CheckResult } from './types.js'

/**
 * Classify an email address via the signal pipeline.
 *
 * Offline path (default): syntax → allowlist → relay → typo → static domain.
 * Network path (`mx: true`): + infra MX host / MX IP fingerprint under a
 * time budget. Weak signals (heuristics) can at most yield `suspicious`.
 *
 * Public API is unchanged from 0.2.x for common call sites.
 */
export async function check(input: unknown, options: CheckOptions = {}): Promise<CheckResult> {
  return runPipeline(input, options)
}

/**
 * Synchronous offline convenience. True only when the curated disposable
 * domain set matches, or the domain is a known provider typo. Relays,
 * allowlisted, invalid, suspicious-only, and unknown domains all return false.
 * Does not resolve MX.
 */
export function isDisposable(input: unknown): boolean {
  const normalized = normalizeEmail(input)
  if ('code' in normalized) return false

  const { domain, registrableDomain } = normalized
  const candidates = domainCandidates(domain, registrableDomain)

  if (matchAllowlist(candidates, domain)) return false
  if (matchRelay(candidates)) return false
  if (matchTypo(domain, candidates)) return true
  return matchDisposable(domain, candidates) !== null
}
