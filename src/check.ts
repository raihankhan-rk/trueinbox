import { domainCandidates, normalizeEmail } from './normalize.js'
import {
  disposableDomains,
  matchAllowlist,
  matchDomainSet,
  matchMxHost,
  matchRelay,
} from './datasets.js'
import type {
  CheckOptions,
  CheckResult,
  DisposableResult,
  InvalidResult,
  MxResolver,
  OkResult,
  RelayResult,
} from './types.js'

function invalid(email: string, message: string): InvalidResult {
  return {
    verdict: 'invalid',
    email,
    domain: null,
    confidence: 'certain',
    reasons: [{ code: 'invalid_syntax', message }],
  }
}

/**
 * Classify an email address.
 *
 * Offline path (default): syntax → allowlist → relay → disposable domain.
 * Optional MX path: when `{ mx: true }` and a resolver is available, match
 * MX exchanges against known disposable mail infrastructure. Weak signals
 * such as "no MX" never raise confidence above `likely`.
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

  const disposableHit = matchDomainSet(candidates, disposableDomains)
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
    return checkWithMx(email, domain, resolver)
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
): Promise<CheckResult> {
  let hosts: string[]
  try {
    hosts = await resolver(domain)
  } catch {
    // DNS failure is inconclusive — do not punish the user.
    const ok: OkResult = {
      verdict: 'ok',
      email,
      domain,
      confidence: 'likely',
      reasons: [],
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

  const ok: OkResult = {
    verdict: 'ok',
    email,
    domain,
    confidence: 'certain',
    reasons: [],
  }
  return ok
}

/**
 * Synchronous offline convenience. True only when the curated disposable
 * domain set matches. Relays, allowlisted, invalid, and unknown domains
 * all return false.
 */
export function isDisposable(input: unknown): boolean {
  const normalized = normalizeEmail(input)
  if ('code' in normalized) return false

  const { domain, registrableDomain } = normalized
  const candidates = domainCandidates(domain, registrableDomain)

  if (matchAllowlist(candidates, domain)) return false
  if (matchRelay(candidates)) return false
  return matchDomainSet(candidates, disposableDomains) !== null
}
