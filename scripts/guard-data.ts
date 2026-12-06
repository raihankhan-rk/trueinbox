/**
 * CI guard: fail if any disposable domain collides with the allowlist,
 * relay list, shared-infrastructure parents, or Tranco top ~10k —
 * unless listed in data/exceptions.json.
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = join(root, 'data')

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

interface ExceptionsFile {
  entries: Array<{ domain: string; reason: string }>
}

function isUnder(domain: string, suffix: string): boolean {
  return domain === suffix || domain.endsWith(`.${suffix}`)
}

function main(): void {
  const disposable = loadJson<{ domains: string[] }>(join(dataDir, 'disposable.json'))
  const allowlist = loadJson<{ domains: string[] }>(join(dataDir, 'allowlist.json'))
  const relays = loadJson<{ domains: Array<{ domain: string }> }>(join(dataDir, 'relay.json'))
  const shared = loadJson<{ domains: string[] }>(join(dataDir, 'shared-infrastructure.json'))
  const forceRemove = loadJson<{ domains: string[] }>(join(dataDir, 'force-remove.json'))
  const exceptions = loadJson<ExceptionsFile>(join(dataDir, 'exceptions.json'))
  const exceptionSet = new Set(exceptions.entries.map((e) => e.domain.toLowerCase()))
  const forceRemoveSet = new Set(forceRemove.domains.map((d) => d.toLowerCase()))

  const trancoPath = join(dataDir, 'tranco-top.json')
  if (!existsSync(trancoPath)) {
    console.error('Missing data/tranco-top.json — pin a Tranco snapshot before running guards.')
    process.exit(1)
  }
  const tranco = loadJson<{ domains: string[]; source: string }>(trancoPath)
  const trancoSet = new Set(tranco.domains.map((d) => d.toLowerCase()))
  const sharedSet = new Set(shared.domains.map((d) => d.toLowerCase()))

  const errors: string[] = []

  const allow = allowlist.domains.map((d) => d.toLowerCase())
  const relayDomains = relays.domains.map((e) => e.domain.toLowerCase())

  for (let i = 1; i < disposable.domains.length; i++) {
    const prev = disposable.domains[i - 1]!
    const cur = disposable.domains[i]!
    if (cur < prev) {
      errors.push(`disposable.json is not sorted near ${cur}`)
      break
    }
    if (cur === prev) {
      errors.push(`duplicate disposable domain: ${cur}`)
    }
  }

  for (const raw of disposable.domains) {
    const domain = raw.toLowerCase()
    if (exceptionSet.has(domain)) continue

    if (sharedSet.has(domain)) {
      errors.push(`shared-infrastructure parent listed as disposable: ${domain}`)
    }
    if (forceRemoveSet.has(domain)) {
      errors.push(`force-remove domain still listed as disposable: ${domain}`)
    }

    for (const a of allow) {
      if (isUnder(domain, a) || isUnder(a, domain)) {
        errors.push(`allowlist collision: disposable ${domain} vs allowlist ${a}`)
      }
    }

    for (const r of relayDomains) {
      if (isUnder(domain, r) || isUnder(r, domain)) {
        errors.push(`relay collision: disposable ${domain} vs relay ${r}`)
      }
    }

    if (trancoSet.has(domain)) {
      errors.push(
        `Tranco top collision: disposable ${domain} is in pinned top list (${tranco.source})`,
      )
    }
  }

  for (const e of exceptions.entries) {
    if (!e.domain || !e.reason || e.reason.trim().length < 8) {
      errors.push(`exception for ${e.domain ?? '?'} needs a real justification`)
    }
    if (sharedSet.has(e.domain.toLowerCase())) {
      errors.push(`exception ${e.domain} is shared infrastructure — remove from disposable instead`)
    }
  }

  if (errors.length) {
    console.error(`data guard failed with ${errors.length} issue(s):`)
    for (const e of errors.slice(0, 50)) console.error(`  - ${e}`)
    if (errors.length > 50) console.error(`  … and ${errors.length - 50} more`)
    process.exit(1)
  }

  console.log(
    `data guard OK — disposable=${disposable.domains.length} allowlist=${allow.length} relay=${relayDomains.length} shared=${sharedSet.size} tranco=${tranco.domains.length}`,
  )
}

main()
