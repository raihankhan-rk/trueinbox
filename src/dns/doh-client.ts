import type { DnsAResult, DnsClient, DnsMxResult } from '../types.js'

export interface DohClientOptions {
  /** DoH JSON endpoint. Default: Cloudflare. */
  endpoint?: string
  /** Optional fetch implementation (edge / tests). */
  fetchImpl?: typeof fetch
}

interface DohAnswer {
  name?: string
  type?: number
  TTL?: number
  data?: string
}

interface DohResponse {
  Status?: number
  Answer?: DohAnswer[]
}

const TYPE_A = 1
const TYPE_MX = 15

async function dohQuery(
  endpoint: string,
  name: string,
  type: number,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<DohResponse> {
  const url = `${endpoint}?name=${encodeURIComponent(name)}&type=${type}`
  const init: RequestInit = { headers: { accept: 'application/dns-json' } }
  if (signal) init.signal = signal
  const res = await fetchImpl(url, init)
  if (!res.ok) throw new Error(`DoH HTTP ${res.status}`)
  return (await res.json()) as DohResponse
}

/**
 * DNS-over-HTTPS client (Cloudflare by default). Works in edge/workers/browsers.
 */
export function createDohDnsClient(options: DohClientOptions = {}): DnsClient {
  const endpoint = options.endpoint ?? 'https://cloudflare-dns.com/dns-query'
  const fetchImpl = options.fetchImpl ?? fetch

  return {
    async mx(domain: string, signal?: AbortSignal): Promise<DnsMxResult> {
      try {
        const data = await dohQuery(endpoint, domain, TYPE_MX, fetchImpl, signal)
        // RFC 1035 RCODEs: 0 NOERROR, 3 NXDOMAIN; 2 SERVFAIL and others → error (fail-open).
        if (data.Status === 3) return { status: 'nxdomain', hosts: [] }
        if (data.Status !== undefined && data.Status !== 0) {
          return { status: 'error', hosts: [], detail: `RCODE_${data.Status}` }
        }
        const answers = (data.Answer ?? []).filter((a) => a.type === TYPE_MX && a.data)
        if (!answers.length) {
          return { status: 'nodata', hosts: [] }
        }
        // DoH MX data is "priority exchange"
        const parsed = answers
          .map((a) => {
            const parts = String(a.data).trim().split(/\s+/)
            const priority = Number(parts[0] ?? 0)
            const exchange = (parts[1] ?? parts[0] ?? '').replace(/\.$/, '').toLowerCase()
            return { priority, exchange }
          })
          .filter((p) => p.exchange)
          .sort((a, b) => a.priority - b.priority)
        const hosts = parsed.map((p) => p.exchange)
        const ttl = answers[0]?.TTL
        return { status: 'ok', hosts, ...(ttl !== undefined ? { ttl } : {}) }
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'error'
        if (detail.includes('abort')) return { status: 'error', hosts: [], detail: 'ETIMEOUT' }
        return { status: 'error', hosts: [], detail }
      }
    },

    async a(host: string, signal?: AbortSignal): Promise<DnsAResult> {
      try {
        const data = await dohQuery(endpoint, host, TYPE_A, fetchImpl, signal)
        if (data.Status === 3) return { status: 'nxdomain', ips: [] }
        if (data.Status !== undefined && data.Status !== 0) {
          return { status: 'error', ips: [], detail: `RCODE_${data.Status}` }
        }
        const ips = (data.Answer ?? [])
          .filter((a) => a.type === TYPE_A && a.data)
          .map((a) => String(a.data))
        if (!ips.length) return { status: 'nodata', ips: [] }
        const ttl = data.Answer?.[0]?.TTL
        return { status: 'ok', ips, ...(ttl !== undefined ? { ttl } : {}) }
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'error'
        if (detail.includes('abort')) return { status: 'error', ips: [], detail: 'ETIMEOUT' }
        return { status: 'error', ips: [], detail }
      }
    },
  }
}
