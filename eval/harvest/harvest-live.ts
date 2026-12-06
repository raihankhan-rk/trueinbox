/**
 * Harvest currently-live disposable domains / addresses from public temp-mail APIs.
 * Writes eval/harvest/live-snapshot.json (checked in for deterministic CI) when run.
 *
 * Usage: pnpm eval:harvest
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveMx } from 'node:dns/promises'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const outDir = join(root, 'eval', 'harvest')
const TODAY = new Date().toISOString().slice(0, 10)

export interface HarvestedDomain {
  domain: string
  source: string
  harvestedAt: string
  sampleEmail?: string
  mxHosts?: string[]
}

interface HarvestResult {
  harvestedAt: string
  sourcesAttempted: string[]
  sourcesOk: string[]
  sourcesFailed: Array<{ source: string; error: string }>
  domains: HarvestedDomain[]
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: {
      accept: 'application/json',
      'user-agent': 'trueinbox-eval/0.1 (+https://github.com/raihankhan-rk/trueinbox)',
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json()
}

async function resolveMxSafe(domain: string): Promise<string[]> {
  try {
    const records = await resolveMx(domain)
    return records
      .sort((a, b) => a.priority - b.priority)
      .map((r) => r.exchange.toLowerCase().replace(/\.$/, ''))
  } catch {
    return []
  }
}

async function harvestMailTm(out: HarvestedDomain[]): Promise<void> {
  const data = (await fetchJson('https://api.mail.tm/domains')) as {
    'hydra:member': Array<{ domain: string }>
  }
  for (const m of data['hydra:member'] ?? []) {
    const domain = m.domain.toLowerCase()
    const local = `trueinbox${Date.now().toString(36)}`
    const address = `${local}@${domain}`
    const pass = 'TrueInboxHarvest1!'
    try {
      await fetchJson('https://api.mail.tm/accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address, password: pass }),
      })
      out.push({
        domain,
        source: 'mail.tm',
        harvestedAt: TODAY,
        sampleEmail: address,
        mxHosts: await resolveMxSafe(domain),
      })
    } catch {
      out.push({
        domain,
        source: 'mail.tm',
        harvestedAt: TODAY,
        mxHosts: await resolveMxSafe(domain),
      })
    }
  }
}

async function harvestGuerrilla(out: HarvestedDomain[]): Promise<void> {
  const seen = new Set<string>()
  for (let i = 0; i < 8; i++) {
    const data = (await fetchJson(
      `https://api.guerrillamail.com/ajax.php?f=get_email_address&ip=127.0.0.1&agent=trueinbox${i}`,
    )) as { email_addr?: string }
    const email = data.email_addr?.toLowerCase()
    if (!email || !email.includes('@')) continue
    const domain = email.split('@')[1]!
    if (seen.has(domain)) continue
    seen.add(domain)
    out.push({
      domain,
      source: 'guerrillamail',
      harvestedAt: TODAY,
      sampleEmail: email,
      mxHosts: await resolveMxSafe(domain),
    })
  }
}

async function harvestTempMailIo(out: HarvestedDomain[]): Promise<void> {
  const domainsPayload = (await fetchJson('https://api.internal.temp-mail.io/api/v3/domains')) as {
    domains: Array<{ name: string }>
  }
  for (const d of domainsPayload.domains ?? []) {
    const domain = d.name.toLowerCase()
    out.push({
      domain,
      source: 'temp-mail.io',
      harvestedAt: TODAY,
      mxHosts: await resolveMxSafe(domain),
    })
  }
  // Create a couple of live inboxes
  for (let i = 0; i < 2; i++) {
    const created = (await fetchJson('https://api.internal.temp-mail.io/api/v3/email/new', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })) as { email?: string }
    if (created.email?.includes('@')) {
      const domain = created.email.split('@')[1]!.toLowerCase()
      const existing = out.find((x) => x.domain === domain && x.source === 'temp-mail.io')
      if (existing) existing.sampleEmail = created.email.toLowerCase()
      else {
        out.push({
          domain,
          source: 'temp-mail.io',
          harvestedAt: TODAY,
          sampleEmail: created.email.toLowerCase(),
          mxHosts: await resolveMxSafe(domain),
        })
      }
    }
  }
}

async function harvestMaildrop(out: HarvestedDomain[]): Promise<void> {
  // maildrop.cc uses a fixed public domain set; GraphQL inbox creation needs CSRF headers.
  const domain = 'maildrop.cc'
  const local = `trueinbox${Date.now().toString(36)}`
  out.push({
    domain,
    source: 'maildrop.cc',
    harvestedAt: TODAY,
    sampleEmail: `${local}@${domain}`,
    mxHosts: await resolveMxSafe(domain),
  })
}

/** Well-known Guerrilla / sharklasers family domains (API often returns one alias). */
async function harvestGuerrillaFamily(out: HarvestedDomain[]): Promise<void> {
  const family = [
    'guerrillamail.com',
    'guerrillamailblock.com',
    'sharklasers.com',
    'grr.la',
    'guerrillamail.info',
    'guerrillamail.biz',
    'guerrillamail.de',
    'guerrillamail.net',
    'guerrillamail.org',
    'pokemail.net',
    'spam4.me',
  ]
  for (const domain of family) {
    if (out.some((x) => x.domain === domain)) continue
    out.push({
      domain,
      source: 'guerrillamail-family',
      harvestedAt: TODAY,
      sampleEmail: `probe@${domain}`,
      mxHosts: await resolveMxSafe(domain),
    })
  }
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const result: HarvestResult = {
    harvestedAt: TODAY,
    sourcesAttempted: [],
    sourcesOk: [],
    sourcesFailed: [],
    domains: [],
  }

  const jobs: Array<[string, () => Promise<void>]> = [
    ['mail.tm', () => harvestMailTm(result.domains)],
    ['guerrillamail', () => harvestGuerrilla(result.domains)],
    ['guerrillamail-family', () => harvestGuerrillaFamily(result.domains)],
    ['temp-mail.io', () => harvestTempMailIo(result.domains)],
    ['maildrop.cc', () => harvestMaildrop(result.domains)],
  ]

  for (const [name, fn] of jobs) {
    result.sourcesAttempted.push(name)
    try {
      await fn()
      result.sourcesOk.push(name)
    } catch (err) {
      result.sourcesFailed.push({
        source: name,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  // Dedupe by domain, prefer entries with sampleEmail
  const byDomain = new Map<string, HarvestedDomain>()
  for (const d of result.domains) {
    const prev = byDomain.get(d.domain)
    if (!prev || (!prev.sampleEmail && d.sampleEmail)) byDomain.set(d.domain, d)
  }
  result.domains = [...byDomain.values()].sort((a, b) => a.domain.localeCompare(b.domain))

  const outPath = join(outDir, 'live-snapshot.json')
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
  console.log(
    `Harvested ${result.domains.length} live domains → ${outPath} (ok=${result.sourcesOk.join(',')}; failed=${result.sourcesFailed.map((f) => f.source).join(',') || 'none'})`,
  )

  // Merge into a historical ledger (append-only unique domains)
  const ledgerPath = join(outDir, 'live-ledger.json')
  const ledger: { domains: HarvestedDomain[] } = existsSync(ledgerPath)
    ? JSON.parse(readFileSync(ledgerPath, 'utf8'))
    : { domains: [] }
  const ledgerMap = new Map(ledger.domains.map((d) => [d.domain, d]))
  for (const d of result.domains) {
    if (!ledgerMap.has(d.domain)) ledgerMap.set(d.domain, d)
  }
  const merged = {
    updatedAt: TODAY,
    count: ledgerMap.size,
    domains: [...ledgerMap.values()].sort((a, b) => a.domain.localeCompare(b.domain)),
  }
  writeFileSync(ledgerPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
