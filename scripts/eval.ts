/**
 * Run the labeled evaluation set and print precision / recall / FP rate.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, isDisposable } from '../src/index.js'

interface EvalCase {
  email: string
  label: 'disposable' | 'ok' | 'relay' | 'invalid'
  note?: string
}

interface EvalFile {
  cases: EvalCase[]
}

async function main(): Promise<void> {
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'cases.json')
  const { cases } = JSON.parse(readFileSync(path, 'utf8')) as EvalFile

  let tp = 0
  let fp = 0
  let tn = 0
  let fn = 0
  let relayOk = 0
  let relayFail = 0
  let invalidOk = 0
  let invalidFail = 0
  const failures: string[] = []

  for (const c of cases) {
    const result = await check(c.email)
    const flagged = result.verdict === 'disposable'
    const syncFlag = isDisposable(c.email)

    if (c.label === 'disposable') {
      if (flagged && syncFlag) tp++
      else {
        fn++
        failures.push(`FN: ${c.email} → ${result.verdict}`)
      }
    } else if (c.label === 'ok') {
      if (!flagged && !syncFlag && result.verdict === 'ok') tn++
      else {
        fp++
        failures.push(`FP: ${c.email} → ${result.verdict} ${JSON.stringify(result.reasons)}`)
      }
    } else if (c.label === 'relay') {
      if (result.verdict === 'relay' && !syncFlag) relayOk++
      else {
        relayFail++
        failures.push(`RELAY: ${c.email} → ${result.verdict}`)
      }
    } else if (c.label === 'invalid') {
      if (result.verdict === 'invalid' && !syncFlag) invalidOk++
      else {
        invalidFail++
        failures.push(`INVALID: ${c.email} → ${result.verdict}`)
      }
    }
  }

  const precision = tp + fp === 0 ? 1 : tp / (tp + fp)
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn)
  const fpr = fp + tn === 0 ? 0 : fp / (fp + tn)

  const report = {
    total: cases.length,
    disposable: { tp, fp, tn, fn, precision, recall, falsePositiveRate: fpr },
    relay: { ok: relayOk, fail: relayFail },
    invalid: { ok: invalidOk, fail: invalidFail },
  }

  console.log(JSON.stringify(report, null, 2))
  if (failures.length) {
    console.error('failures:')
    for (const f of failures) console.error(`  ${f}`)
  }

  // Hard fail CI on any false positive or misclassified relay/invalid.
  if (fp > 0 || relayFail > 0 || invalidFail > 0) {
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
