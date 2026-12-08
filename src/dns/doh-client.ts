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
  Authority?: DohAnswer[]
}

const TYPE_A = 1
const TYPE_SOA = 6
const TYPE_MX = 15

/** SOA RDATA ends with MINIMUM (negative-caching TTL, seconds). */
function soaMinimum(data: DohResponse): number | undefined {
  for (const section of [data.Authority, data.Answer]) {
    if (!section) continue
    for (const a of section) {
      if (a.type !== TYPE_SOA || !a.data) continue
      const parts = String(a.data).trim().split(/\s+/)
      const min = Number(parts[parts.length - 1])
      if (Number.isFinite(min) && min > 0) return min
    }
  }
  return undefined
}

function withNegativeTtl<T extends object>(
  result: T,
  data: DohResponse,
): T & { negativeTtl?: number } {
  const min = soaMinimum(data)
  if (min === undefined) return result
  return { ...result, negativeTtl: min }
}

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
        if (data.Status === 3) {
          return withNegativeTtl({ status: 'nxdomain' as const, hosts: [] }, data)
        }
        if (data.Status !== undefined && data.Status !== 0) {
          return { status: 'error', hosts: [], detail: `RCODE_${data.Status}` }
        }
        const answers = (data.Answer ?? []).filter((a) => a.type === TYPE_MX && a.data)
        if (!answers.length) {
          return withNegativeTtl({ status: 'nodata' as const, hosts: [] }, data)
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
        const priorities = parsed.map((p) => p.priority)
        const ttl = answers[0]?.TTL
        return {
          status: 'ok',
          hosts,
          priorities,
          ...(ttl !== undefined ? { ttl } : {}),
        }
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'error'
        if (detail.includes('abort')) return { status: 'error', hosts: [], detail: 'ETIMEOUT' }
        return { status: 'error', hosts: [], detail }
      }
    },

    async a(host: string, signal?: AbortSignal): Promise<DnsAResult> {
      try {
        const data = await dohQuery(endpoint, host, TYPE_A, fetchImpl, signal)
        if (data.Status === 3) {
          return withNegativeTtl({ status: 'nxdomain' as const, ips: [] }, data)
        }
        if (data.Status !== undefined && data.Status !== 0) {
          return { status: 'error', ips: [], detail: `RCODE_${data.Status}` }
        }
        const ips = (data.Answer ?? [])
          .filter((a) => a.type === TYPE_A && a.data)
          .map((a) => String(a.data))
        if (!ips.length) {
          return withNegativeTtl({ status: 'nodata' as const, ips: [] }, data)
        }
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
