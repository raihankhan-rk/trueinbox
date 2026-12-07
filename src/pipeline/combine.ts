import type {
  CheckResult,
  Confidence,
  DisposableResult,
  Evidence,
  OkResult,
  Reason,
  Strength,
} from '../types.js'

export interface CombineInput {
  email: string
  domain: string | null
  evidence: Evidence[]
  dataVersion: string
}

function strengths(evidence: Evidence[], leaning: Evidence['leaning']): Strength[] {
  return evidence.filter((e) => e.leaning === leaning).map((e) => e.strength)
}

function has(evidence: Evidence[], signal: Evidence['signal'], strength?: Strength): boolean {
  return evidence.some(
    (e) => e.signal === signal && (strength === undefined || e.strength === strength),
  )
}

function reasonsFrom(evidence: Evidence[]): Reason[] {
  const out: Reason[] = []
  for (const e of evidence) {
    switch (e.signal) {
      case 'syntax':
        out.push({ code: 'invalid_syntax', message: e.message })
        break
      case 'allowlist':
        out.push({ code: 'allowlisted', domain: e.matched })
        break
      case 'relay':
        out.push({
          code: 'relay_domain',
          domain: e.matched,
          matched: e.matched,
          provider: e.provider,
        })
        break
      case 'typo':
        out.push({
          code: 'typo_domain',
          domain: '',
          matched: e.matched,
          ...(e.suggests ? { suggests: e.suggests } : {}),
        })
        break
      case 'static_domain':
        out.push({
          code: 'disposable_domain',
          domain: '',
          matched: e.matched,
        })
        break
      case 'infra_mx':
        out.push({
          code: 'disposable_mx',
          domain: '',
          mxHost: e.mxHost,
          matched: e.matched,
        })
        break
      case 'infra_ip':
        out.push({
          code: 'disposable_mx_ip',
          domain: '',
          ip: e.ip,
          matched: e.matched,
        })
        break
      case 'dns_status':
        if (e.status === 'nxdomain') out.push({ code: 'nxdomain', domain: '' })
        else if (e.status === 'nodata') out.push({ code: 'no_mx', domain: '' })
        else if (e.status === 'error')
          out.push({
            code: 'mx_lookup_failed',
            domain: '',
            ...(e.detail ? { detail: e.detail } : {}),
          })
        break
      case 'tld_prior':
      case 'lexical':
      case 'mail_auth':
      case 'rdap_age':
      case 'feed':
        // folded into suspicious_signals when needed
        break
    }
  }
  return out
}

function patchDomain(reasons: Reason[], domain: string | null): Reason[] {
  if (!domain) return reasons
  return reasons.map((r) => {
    if (
      (r.code === 'nxdomain' ||
        r.code === 'no_mx' ||
        r.code === 'mx_lookup_failed' ||
        r.code === 'disposable_domain' ||
        r.code === 'disposable_mx' ||
        r.code === 'disposable_mx_ip' ||
        r.code === 'typo_domain') &&
      'domain' in r &&
      (!r.domain || r.domain === '')
    ) {
      return { ...r, domain }
    }
    return r
  })
}

/**
 * Deterministic evidence → verdict combiner.
 *
 * Rules (hard guarantees):
 * - Allowlist / syntax / relay are decisive and short-circuit.
 * - `disposable/certain` only from decisive disposable evidence (static list / typo).
 * - `disposable/likely` needs ≥1 strong, or ≥2 moderate from different families.
 * - Weak signals alone yield at most `suspicious` (≥2 weak, different families).
 * - DNS errors / empty MX stay fail-open (`ok/likely`).
 */
export function combine(input: CombineInput): CheckResult {
  const { email, domain, evidence, dataVersion } = input
  const base = { evidence, dataVersion }

  if (has(evidence, 'syntax')) {
    const syn = evidence.find((e) => e.signal === 'syntax')!
    return {
      verdict: 'invalid',
      email,
      domain: null,
      confidence: 'certain',
      reasons: [
        { code: 'invalid_syntax', message: syn.signal === 'syntax' ? syn.message : 'invalid' },
      ],
      ...base,
    }
  }

  if (has(evidence, 'allowlist')) {
    const a = evidence.find((e) => e.signal === 'allowlist')!
    return {
      verdict: 'ok',
      email,
      domain: domain!,
      confidence: 'certain',
      reasons: [{ code: 'allowlisted', domain: a.signal === 'allowlist' ? a.matched : domain! }],
      ...base,
    }
  }

  if (has(evidence, 'relay')) {
    const r = evidence.find((e) => e.signal === 'relay')!
    if (r.signal !== 'relay') throw new Error('unreachable')
    return {
      verdict: 'relay',
      email,
      domain: domain!,
      confidence: 'certain',
      reasons: [
        {
          code: 'relay_domain',
          domain: domain!,
          matched: r.matched,
          provider: r.provider,
        },
      ],
      ...base,
    }
  }

  const disposableStrengths = strengths(evidence, 'disposable')
  const hasDecisive = disposableStrengths.includes('decisive')
  const strongCount = disposableStrengths.filter((s) => s === 'strong').length
  const moderateFamilies = new Set(
    evidence
      .filter((e) => e.leaning === 'disposable' && e.strength === 'moderate')
      .map((e) => e.signal),
  )
  const weakFamilies = new Set(
    evidence
      .filter((e) => e.leaning === 'disposable' && e.strength === 'weak')
      .map((e) => e.signal),
  )

  if (hasDecisive) {
    const result: CheckResult = {
      verdict: 'disposable',
      email,
      domain: domain!,
      confidence: 'certain',
      reasons: patchDomain(reasonsFrom(evidence), domain) as DisposableResult['reasons'],
      ...base,
    }
    return result
  }

  if (strongCount >= 1 || moderateFamilies.size >= 2) {
    const result: CheckResult = {
      verdict: 'disposable',
      email,
      domain: domain!,
      confidence: 'likely',
      reasons: patchDomain(reasonsFrom(evidence), domain) as DisposableResult['reasons'],
      ...base,
    }
    return result
  }

  // Weak-only → suspicious (never disposable)
  if (weakFamilies.size >= 2) {
    return {
      verdict: 'suspicious',
      email,
      domain: domain!,
      confidence: 'likely',
      reasons: [
        {
          code: 'suspicious_signals',
          detail: [...weakFamilies].sort().join('+'),
        },
      ],
      ...base,
    }
  }

  // DNS status only / unmatched MX / errors → ok/likely
  const dns = evidence.find((e) => e.signal === 'dns_status')
  let confidence: Confidence = 'certain'
  let reasons: Reason[] = []
  if (dns && dns.signal === 'dns_status') {
    confidence = 'likely'
    if (dns.status === 'nxdomain') reasons = [{ code: 'nxdomain', domain: domain! }]
    else if (dns.status === 'nodata') reasons = [{ code: 'no_mx', domain: domain! }]
    else if (dns.status === 'error') {
      reasons = [
        {
          code: 'mx_lookup_failed',
          domain: domain!,
          ...(dns.detail ? { detail: dns.detail } : {}),
        },
      ]
    } else reasons = [] // MX ok but unmatched → likely, empty reasons (0.2.0 compat)
  } else if (evidence.some((e) => e.leaning === 'disposable' && e.strength === 'moderate')) {
    // single moderate alone is not enough → ok/likely with no disposable reason
    confidence = 'likely'
  }

  const ok: OkResult = {
    verdict: 'ok',
    email,
    domain: domain!,
    confidence,
    reasons: reasons as OkResult['reasons'],
    ...base,
  }
  return ok
}
