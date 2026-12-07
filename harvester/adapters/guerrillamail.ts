import { normalizeDomain, type ProviderAdapter } from './types.js'

/**
 * Guerrilla Mail public domains endpoint (best-effort).
 * Datacenter IPs may be blocked — harvest is best-effort.
 */
export const guerrillamailAdapter: ProviderAdapter = {
  id: 'guerrillamail',
  async fetchDomains() {
    const res = await fetch('https://api.guerrillamail.com/ajax.php?f=get_email_list&offset=0', {
      headers: { 'user-agent': 'trueinbox-harvester/0.3' },
    })
    if (!res.ok) return []
    // Fallback: known family domains when the list API shape drifts
    const known = [
      'guerrillamail.com',
      'guerrillamail.org',
      'guerrillamail.net',
      'guerrillamail.biz',
      'guerrillamail.de',
      'sharklasers.com',
      'grr.la',
      'guerrillamailblock.com',
      'pokemail.net',
      'spam4.me',
    ]
    try {
      const data = (await res.json()) as { list?: Array<{ mail_from?: string }> }
      const out = new Set<string>()
      for (const row of data.list ?? []) {
        const from = row.mail_from ?? ''
        const at = from.lastIndexOf('@')
        if (at > 0) {
          const d = normalizeDomain(from.slice(at + 1))
          if (d) out.add(d)
        }
      }
      for (const d of known) out.add(d)
      return [...out]
    } catch {
      return known
    }
  },
}
