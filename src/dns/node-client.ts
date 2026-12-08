import { Resolver } from 'node:dns/promises'
import type { DnsAResult, DnsClient, DnsMxResult } from '../types.js'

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
 * Node.js DNS client backed by `dns.promises.Resolver`.
 */
export function createNodeDnsClient(): DnsClient {
  const resolver = new Resolver()

  return {
    async mx(domain: string, signal?: AbortSignal): Promise<DnsMxResult> {
      try {
        const records = await withAbort(resolver.resolveMx(domain), signal)
        const sorted = [...records].sort((a, b) => a.priority - b.priority)
        const hosts = sorted.map((r) => r.exchange.replace(/\.$/, '').toLowerCase())
        const priorities = sorted.map((r) => r.priority)
        if (!hosts.length) return { status: 'nodata', hosts: [] }
        return { status: 'ok', hosts, priorities }
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code ?? '')
            : ''
        if (code === 'ENOTFOUND') return { status: 'nxdomain', hosts: [], detail: code }
        if (code === 'ENODATA' || code === 'EDNS') return { status: 'nodata', hosts: [] }
        if (code === 'ABORT_ERR') return { status: 'error', hosts: [], detail: 'ETIMEOUT' }
        return { status: 'error', hosts: [], detail: code || 'error' }
      }
    },

    async a(host: string, signal?: AbortSignal): Promise<DnsAResult> {
      try {
        const ips = await withAbort(resolver.resolve4(host), signal)
        if (!ips.length) return { status: 'nodata', ips: [] }
        return { status: 'ok', ips }
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code ?? '')
            : ''
        if (code === 'ENOTFOUND') return { status: 'nxdomain', ips: [], detail: code }
        if (code === 'ENODATA' || code === 'EDNS') return { status: 'nodata', ips: [] }
        if (code === 'ABORT_ERR') return { status: 'error', ips: [], detail: 'ETIMEOUT' }
        return { status: 'error', ips: [], detail: code || 'error' }
      }
    },
  }
}
