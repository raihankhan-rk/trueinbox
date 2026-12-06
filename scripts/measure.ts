/**
 * Measure offline entry bundle size and lookup latency.
 */
import { readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { isDisposable, check } from '../src/index.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  return `${(n / 1024).toFixed(1)} KiB`
}

async function main(): Promise<void> {
  const esmPath = join(root, 'dist', 'index.js')
  const raw = readFileSync(esmPath)
  const gz = gzipSync(raw)
  const size = statSync(esmPath).size

  const samples = [
    'user@gmail.com',
    'x@mailinator.com',
    'a@sub.mailinator.com',
    'hello@example.com',
    'test@10minutemail.com',
    'me@proton.me',
    'x@privaterelay.appleid.com',
  ]

  // Warm up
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

  // Also sanity-check async path cost offline
  const asyncStart = performance.now()
  for (let i = 0; i < 5_000; i++) {
    await check(samples[i % samples.length]!)
  }
  const asyncElapsed = performance.now() - asyncStart
  const perCheckUs = (asyncElapsed / 5_000) * 1000

  const report = {
    bundle: {
      path: 'dist/index.js',
      bytes: size,
      bytesHuman: formatBytes(size),
      gzipBytes: gz.length,
      gzipHuman: formatBytes(gz.length),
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
      method:
        'Local Node process, performance.now(), warm cache, mixed allowlist/disposable/unknown samples.',
    },
  }

  console.log(JSON.stringify(report, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
