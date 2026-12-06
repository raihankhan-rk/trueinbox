/**
 * Measure offline entry bundle size, lookup latency, and optional MX latency.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { isDisposable, check } from '../src/index.js'
import { check as checkNode } from '../src/node.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  return `${(n / 1024).toFixed(1)} KiB`
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, idx)]!
}

async function main(): Promise<void> {
  const esmPath = join(root, 'dist', 'index.js')
  const raw = readFileSync(esmPath)
  const gz = gzipSync(raw)
  const size = statSync(esmPath).size

  const dataDisposable = statSync(join(root, 'data', 'disposable.json')).size
  const dataMx = statSync(join(root, 'data', 'mx-hosts.json')).size
  const dataInfra = statSync(join(root, 'data', 'infra.json')).size
  const dataSharedMx = statSync(join(root, 'data', 'shared-mx.json')).size

  const samples = [
    'user@gmail.com',
    'x@mailinator.com',
    'a@sub.mailinator.com',
    'hello@example.com',
    'test@10minutemail.com',
    'me@proton.me',
    'x@privaterelay.appleid.com',
  ]

  for (let i = 0; i < 1000; i++) {
    isDisposable(samples[i % samples.length]!)
  }

  const iterations = 50_000
  const start = performance.now()
  for (let i = 0; i < iterations; i++) {
    isDisposable(samples[i % samples.length]!)
  }
  const elapsed = performance.now() - start
  const perLookupUs = (elapsed / iterations) * 1000

  const asyncStart = performance.now()
  for (let i = 0; i < 5_000; i++) {
    await check(samples[i % samples.length]!)
  }
  const asyncElapsed = performance.now() - asyncStart
  const perCheckUs = (asyncElapsed / 5_000) * 1000

  // MX latency sample against a small set of known domains (native resolver).
  const mxDomains = [
    'gmail.com',
    'outlook.com',
    'yahoo.com',
    'proton.me',
    'mailinator.com',
    'yopmail.com',
    'guerrillamail.com',
    'temp-mail.org',
    'example.com',
    'kernel.org',
  ]
  const mxTimes: number[] = []
  for (const domain of mxDomains) {
    const t0 = performance.now()
    await checkNode(`measure@${domain}`, { mx: true, mxTimeoutMs: 2500 })
    mxTimes.push(performance.now() - t0)
  }
  // Second pass for a slightly warmer cache picture
  for (const domain of mxDomains) {
    const t0 = performance.now()
    await checkNode(`measure@${domain}`, { mx: true, mxTimeoutMs: 2500 })
    mxTimes.push(performance.now() - t0)
  }
  const mxSorted = [...mxTimes].sort((a, b) => a - b)

  const report = {
    measuredAt: new Date().toISOString(),
    bundle: {
      path: 'dist/index.js',
      bytes: size,
      bytesHuman: formatBytes(size),
      gzipBytes: gz.length,
      gzipHuman: formatBytes(gz.length),
      disposableJsonBytes: dataDisposable,
      disposableJsonHuman: formatBytes(dataDisposable),
      mxHostsJsonBytes: dataMx,
      mxHostsJsonHuman: formatBytes(dataMx),
      infraJsonBytes: dataInfra,
      infraJsonHuman: formatBytes(dataInfra),
      sharedMxJsonBytes: dataSharedMx,
      sharedMxJsonHuman: formatBytes(dataSharedMx),
    },
    latency: {
      isDisposable: {
        iterations,
        totalMs: Number(elapsed.toFixed(2)),
        avgMicroseconds: Number(perLookupUs.toFixed(3)),
      },
      checkOffline: {
        iterations: 5_000,
        totalMs: Number(asyncElapsed.toFixed(2)),
        avgMicroseconds: Number(perCheckUs.toFixed(3)),
      },
      mxNative: {
        samples: mxTimes.length,
        domains: mxDomains,
        p50Ms: Number(percentile(mxSorted, 50).toFixed(2)),
        p95Ms: Number(percentile(mxSorted, 95).toFixed(2)),
        maxMs: Number(mxSorted[mxSorted.length - 1]!.toFixed(2)),
        note: 'Native dns.promises.resolveMx from this host; includes cold+warm passes over a fixed 10-domain set. Not comparable to DoH sandbox numbers from the external eval.',
      },
      method:
        'Local Node process, performance.now(), warm cache for offline path; mixed allowlist/disposable/unknown samples.',
    },
  }

  writeFileSync(join(root, 'eval', 'measure-report.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify(report, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
