import type { DnsClient, DnsMxResult, MxResolver } from '../types.js'

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) {
    const err = new Error('aborted') as Error & { code: string }
    err.code = 'ABORT_ERR'
    return Promise.reject(err)
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      const err = new Error('aborted') as Error & { code: string }
      err.code = 'ABORT_ERR'
      reject(err)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort)
        resolve(v)
      },
      (e) => {
        signal.removeEventListener('abort', onAbort)
        reject(e)
      },
    )
  })
}

/**
 * Adapt the legacy 0.2 `MxResolver` (throws / returns string[]) into DnsClient.
 * A-lookups are unsupported (infra_ip becomes a no-op without a real client).
 */
export function adaptMxResolver(resolver: MxResolver): DnsClient {
  return {
    async mx(domain: string, signal?: AbortSignal): Promise<DnsMxResult> {
      try {
        const hosts = await withAbort(resolver(domain), signal)
        if (!hosts.length) return { status: 'nodata', hosts: [] }
        const normalized = hosts.map((h) => h.replace(/\.$/, '').toLowerCase())
        // Legacy resolvers return preference order; synthesize ascending priorities.
        return {
          status: 'ok',
          hosts: normalized,
          priorities: normalized.map((_, i) => i),
        }
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code ?? '')
            : ''
        const message =
          err && typeof err === 'object' && 'message' in err
            ? String((err as { message?: unknown }).message ?? '')
            : ''
        if (code === 'ABORT_ERR') {
          return { status: 'error', hosts: [], detail: 'ETIMEOUT' }
        }
        if (
          code === 'ENOTFOUND' ||
          code === 'ENXDOMAIN' ||
          /\bENOTFOUND\b|\bNXDOMAIN\b/i.test(message)
        ) {
          return { status: 'nxdomain', hosts: [], detail: code || 'ENOTFOUND' }
        }
        if (code === 'ENODATA' || code === 'EDNS') {
          return { status: 'nodata', hosts: [] }
        }
        return { status: 'error', hosts: [], detail: code || message || 'error' }
      }
    },
    async a() {
      return { status: 'nodata', ips: [] }
    },
  }
}
