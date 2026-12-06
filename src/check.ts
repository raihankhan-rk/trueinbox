import { domainCandidates, normalizeEmail } from './normalize.js'
import { matchAllowlist, matchDisposable, matchMxHost, matchRelay, matchTypo } from './datasets.js'
import type {
  CheckOptions,
  CheckResult,
  DisposableResult,
  InvalidResult,
  MxResolver,
  OkResult,
  RelayResult,
} from './types.js'
import { DEFAULT_MX_TIMEOUT_MS } from './types.js'

function invalid(email: string, message: string): InvalidResult {
  return {
    verdict: 'invalid',
    email,
    domain: null,
    confidence: 'certain',
    reasons: [{ code: 'invalid_syntax', message }],
  }
}

function isNxDomainError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : ''
  if (code === 'ENOTFOUND' || code === 'ENXDOMAIN') return true
  const message = 'message' in err ? String((err as { message?: unknown }).message ?? '') : ''
  return /\bENOTFOUND\b|\bNXDOMAIN\b/i.test(message)
}

async function resolveWithTimeout(
  resolver: MxResolver,
  domain: string,
  timeoutMs: number,
): Promise<string[]> {
  if (!timeoutMs || timeoutMs <= 0) return resolver(domain)

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      resolver(domain),
      new Promise<string[]>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`MX lookup timed out after ${timeoutMs}ms`)
          ;(err as Error & { code: string }).code = 'ETIMEOUT'
          reject(err)
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Classify an email address.
 *
 * Offline path (default): syntax → allowlist → relay → typo → disposable domain.
 * Optional MX path: when `{ mx: true }` and a resolver is available, match
 * MX exchanges against known disposable mail infrastructure. Weak signals
 * such as "no MX" / NXDOMAIN / unmatched MX never raise confidence above `likely`.
 */
export async function check(input: unknown, options: CheckOptions = {}): Promise<CheckResult> {
  const normalized = normalizeEmail(input)
  if ('code' in normalized) {
    const raw = typeof input === 'string' ? input.trim() : ''
    return invalid(raw, normalized.message)
  }

  const { email, domain, registrableDomain } = normalized
  const candidates = domainCandidates(domain, registrableDomain)

  // Allowlist always wins — never flag major providers / education / gov.
  const allowHit = matchAllowlist(candidates, domain)
  if (allowHit) {
    const result: OkResult = {
      verdict: 'ok',
      email,
      domain,
      confidence: 'certain',
      reasons: [{ code: 'allowlisted', domain: allowHit }],
    }
    return result
  }

  const relayHit = matchRelay(candidates)
  if (relayHit) {
    const result: RelayResult = {
      verdict: 'relay',
      email,
      domain,
      confidence: 'certain',
      reasons: [
        {
          code: 'relay_domain',
          domain,
          matched: relayHit.matched,
          provider: relayHit.provider,
        },
      ],
    }
    return result
  }

  // Typo / typosquat domains — rejected for signups, but not labeled disposable_domain.
  const typoHit = matchTypo(domain, candidates)
  if (typoHit) {
    const result: DisposableResult = {
      verdict: 'disposable',
      email,
      domain,
      confidence: 'certain',
      reasons: [
        {
          code: 'typo_domain',
          domain,
          matched: typoHit.domain,
          ...(typoHit.suggests ? { suggests: typoHit.suggests } : {}),
        },
      ],
    }
    return result
  }

  const disposableHit = matchDisposable(domain, candidates)
  if (disposableHit) {
    const result: DisposableResult = {
      verdict: 'disposable',
      email,
      domain,
      confidence: 'certain',
      reasons: [
        {
          code: 'disposable_domain',
          domain,
          matched: disposableHit,
        },
      ],
    }
    return result
  }

  if (options.mx) {
    const resolver = options.mxResolver
    if (!resolver) {
      throw new Error('MX checks require options.mxResolver, or import check from "trueinbox/node"')
    }
    const timeoutMs = options.mxTimeoutMs ?? DEFAULT_MX_TIMEOUT_MS
    return checkWithMx(email, domain, resolver, timeoutMs)
  }

  const ok: OkResult = {
    verdict: 'ok',
    email,
    domain,
    confidence: 'certain',
    reasons: [],
  }
  return ok
}

async function checkWithMx(
  email: string,
  domain: string,
  resolver: MxResolver,
  timeoutMs: number,
): Promise<CheckResult> {
  let hosts: string[]
  try {
    hosts = await resolveWithTimeout(resolver, domain, timeoutMs)
  } catch (err) {
    if (isNxDomainError(err)) {
      const ok: OkResult = {
        verdict: 'ok',
        email,
        domain,
        confidence: 'likely',
        reasons: [{ code: 'nxdomain', domain }],
      }
      return ok
    }
    // DNS failure / timeout is inconclusive — do not punish the user.
    const detail =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : undefined
    const ok: OkResult = {
      verdict: 'ok',
      email,
      domain,
      confidence: 'likely',
      reasons: [{ code: 'mx_lookup_failed', domain, ...(detail ? { detail } : {}) }],
    }
    return ok
  }

  if (hosts.length === 0) {
    const ok: OkResult = {
      verdict: 'ok',
      email,
      domain,
      confidence: 'likely',
      reasons: [{ code: 'no_mx', domain }],
    }
    return ok
  }

  const mxHit = matchMxHost(hosts)
  if (mxHit) {
    const result: DisposableResult = {
      verdict: 'disposable',
      email,
      domain,
      confidence: 'likely',
      reasons: [
        {
          code: 'disposable_mx',
          domain,
          mxHost: mxHit.mxHost,
          matched: mxHit.matched,
        },
      ],
    }
    return result
  }

  // MX exists and did not match burner infrastructure — suggestive, not proof.
  const ok: OkResult = {
    verdict: 'ok',
    email,
    domain,
    confidence: 'likely',
    reasons: [],
  }
  return ok
}

/**
 * Synchronous offline convenience. True only when the curated disposable
 * domain set matches, or the domain is a known provider typo. Relays,
 * allowlisted, invalid, and unknown domains all return false.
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
