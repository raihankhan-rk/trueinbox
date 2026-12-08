import { domainCandidates, normalizeEmail } from '../normalize.js'
import { getProcessDnsCache } from './cache.js'
import { combine } from './combine.js'
import { defaultOfflineSignals, defaultNetworkSignals, heuristicSignals } from '../signals/index.js'
import { adaptMxResolver } from '../dns/adapt.js'
import { DATA_VERSION } from '../datasets.js'
import type {
  CheckOptions,
  CheckResult,
  DnsClient,
  Evidence,
  Signal,
  SignalContext,
} from '../types.js'
import { DEFAULT_NETWORK_TIMEOUT_MS } from '../types.js'

function resolveDns(options: CheckOptions): DnsClient | undefined {
  if (options.network?.dns) return options.network.dns
  if (options.mxResolver) return adaptMxResolver(options.mxResolver)
  return undefined
}

function resolveTimeoutMs(options: CheckOptions): number {
  if (options.network?.timeoutMs !== undefined) return options.network.timeoutMs
  if (options.mxTimeoutMs !== undefined) return options.mxTimeoutMs
  return DEFAULT_NETWORK_TIMEOUT_MS
}

function buildSignalList(options: CheckOptions): Signal[] {
  if (options.signals) return options.signals
  const list = [...defaultOfflineSignals]
  if (options.mx) list.push(...defaultNetworkSignals)
  if (options.heuristics) list.push(...heuristicSignals)
  return list
}

/**
 * Run the signal pipeline under a time budget and combine evidence.
 */
export async function runPipeline(
  input: unknown,
  options: CheckOptions = {},
): Promise<CheckResult> {
  const normalized = normalizeEmail(input)
  if ('code' in normalized) {
    const raw = typeof input === 'string' ? input.trim() : ''
    return combine({
      email: raw,
      domain: null,
      evidence: [
        {
          signal: 'syntax',
          leaning: 'invalid',
          strength: 'decisive',
          message: normalized.message,
        },
      ],
      dataVersion: DATA_VERSION,
    })
  }

  const { email, domain, registrableDomain } = normalized
  const candidates = domainCandidates(domain, registrableDomain)
  const timeoutMs = resolveTimeoutMs(options)
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  if (timeoutMs > 0) {
    timer = setTimeout(() => controller.abort(), timeoutMs)
  }

  const cache = options.cache ?? getProcessDnsCache()
  const dns = options.mx ? resolveDns(options) : undefined
  if (options.mx && !dns) {
    if (timer) clearTimeout(timer)
    throw new Error(
      'check(..., { mx: true }) needs a DNS client. Import check from "trueinbox/doh" (Node + edge) or "trueinbox/node" (Node OS resolver), or pass network.dns / mxResolver. The main "trueinbox" entry is offline/list-only unless you inject DNS. Requires trueinbox@0.4.0+ for /doh and /node exports.',
    )
  }

  const signals = buildSignalList(options)
  const evidence: Evidence[] = []
  const memo = new Map<string, Promise<unknown>>()

  try {
    for (const sig of signals) {
      if (controller.signal.aborted) {
        evidence.push({
          signal: 'dns_status',
          leaning: 'neutral',
          strength: 'weak',
          status: 'error',
          detail: 'ETIMEOUT',
        })
        break
      }

      // Short-circuit: decisive legit / relay / invalid / disposable stop the pipeline.
      if (
        evidence.some(
          (e) =>
            (e.leaning === 'legit' || e.leaning === 'relay' || e.leaning === 'invalid') &&
            e.strength === 'decisive',
        )
      ) {
        break
      }
      if (evidence.some((e) => e.leaning === 'disposable' && e.strength === 'decisive')) {
        break
      }

      if (sig.tier !== 'offline' && !options.mx && sig.id !== 'tld_prior') {
        // network/remote signals only when mx/heuristics enabled appropriately
        if (sig.tier === 'network' && !options.mx) continue
      }

      const ctx: SignalContext = {
        email,
        domain,
        registrable: registrableDomain,
        candidates,
        cache,
        signal: controller.signal,
        prior: evidence,
        memo,
      }
      if (dns) ctx.dns = dns

      try {
        const got = await sig.run(ctx)
        evidence.push(...got)
      } catch (err) {
        if (sig.tier === 'network') {
          const detail =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code?: unknown }).code ?? 'error')
              : 'error'
          evidence.push({
            signal: 'dns_status',
            leaning: 'neutral',
            strength: 'weak',
            status: 'error',
            detail,
          })
        }
      }
    }
  } finally {
    if (timer) clearTimeout(timer)
  }

  return combine({
    email,
    domain,
    evidence,
    dataVersion: DATA_VERSION,
  })
}
