import { parse as parseDomain } from 'tldts'

export interface NormalizedEmail {
  email: string
  local: string
  domain: string
  /** Registrable domain (eTLD+1), e.g. example.co.uk */
  registrableDomain: string
}

export type NormalizeError = { code: 'invalid_syntax'; message: string }

/**
 * Pragmatic email normalization:
 * - trim outer whitespace
 * - require a single @ with non-empty local and domain
 * - lowercase domain; leave local as-is except for comparisons we don't need
 * - convert IDN domain labels to punycode via tldts
 * - reject domains that are not a valid hostname / have no registrable domain
 *
 * Plus-addressing (user+tag@domain) is preserved in `local` and does not
 * affect domain classification.
 */
export function normalizeEmail(input: unknown): NormalizedEmail | NormalizeError {
  if (typeof input !== 'string') {
    return { code: 'invalid_syntax', message: 'Email must be a string' }
  }

  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return { code: 'invalid_syntax', message: 'Email is empty' }
  }
  if (trimmed.length > 254) {
    return { code: 'invalid_syntax', message: 'Email exceeds 254 characters' }
  }

  const at = trimmed.lastIndexOf('@')
  if (at <= 0 || at === trimmed.length - 1) {
    return { code: 'invalid_syntax', message: 'Email must contain local@domain' }
  }
  if (trimmed.indexOf('@') !== at) {
    // More than one @ — only allow quoted locals in full RFC; we reject.
    return { code: 'invalid_syntax', message: 'Email must contain exactly one @' }
  }

  const local = trimmed.slice(0, at)
  const rawDomain = trimmed.slice(at + 1)

  if (local.length === 0 || local.length > 64) {
    return { code: 'invalid_syntax', message: 'Local part length is invalid' }
  }
  // Reject spaces / control chars in local; allow common + . _ - etc.
  if (
    [...local].some((ch) => {
      const code = ch.charCodeAt(0)
      return code <= 0x1f || code === 0x7f || /\s/.test(ch)
    })
  ) {
    return { code: 'invalid_syntax', message: 'Local part contains invalid characters' }
  }

  if (rawDomain.includes(' ')) {
    return { code: 'invalid_syntax', message: 'Domain contains whitespace' }
  }

  const asciiDomain = hostnameToAscii(rawDomain)
  if (!asciiDomain) {
    return { code: 'invalid_syntax', message: 'Domain is not a valid hostname' }
  }

  const parsed = parseDomain(asciiDomain, { allowPrivateDomains: false })
  if (!parsed.hostname || !parsed.domain || parsed.isIp) {
    return { code: 'invalid_syntax', message: 'Domain is not a valid hostname' }
  }

  // Never treat a bare public suffix as a mailbox domain.
  if (parsed.isIcann && parsed.publicSuffix === parsed.hostname) {
    return { code: 'invalid_syntax', message: 'Domain is a public suffix' }
  }

  const domain = parsed.hostname.toLowerCase()
  const registrableDomain = parsed.domain.toLowerCase()

  return {
    email: `${local}@${domain}`,
    local,
    domain,
    registrableDomain,
  }
}

/** Convert an IDN hostname to ASCII/punycode via the URL parser (edge-safe). */
function hostnameToAscii(raw: string): string | null {
  try {
    // URL normalizes IDN labels to punycode (xn--…).
    const host = new URL(`http://${raw}`).hostname
    return host || null
  } catch {
    return null
  }
}

/**
 * Candidate domains to look up, most-specific first, down to eTLD+1.
 * Never includes the public suffix alone.
 *
 * Example: a.b.tempmail.com → ["a.b.tempmail.com", "b.tempmail.com", "tempmail.com"]
 */
export function domainCandidates(domain: string, registrableDomain: string): string[] {
  const candidates: string[] = []
  let current = domain.toLowerCase()
  const stop = registrableDomain.toLowerCase()

  while (true) {
    candidates.push(current)
    if (current === stop) break
    const dot = current.indexOf('.')
    if (dot === -1) break
    current = current.slice(dot + 1)
    if (!current.endsWith(stop) && current !== stop) {
      // Safety: do not walk above registrable domain.
      break
    }
  }

  return candidates
}
