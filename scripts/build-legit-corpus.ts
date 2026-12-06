/**
 * Build a large legitimate-domain corpus independent of any disposable list.
 * Sources: Tranco top-N, Hipo university domains, free/ISP mailbox providers,
 * Fortune-ish well-known company domains.
 *
 * Usage: pnpm eval:build-legit
 */
import { createWriteStream, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { parse as parseDomain } from 'tldts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'eval', 'corpora')
const TODAY = new Date().toISOString().slice(0, 10)
const TRANCO_N = 100_000

interface CorpusEntry {
  domain: string
  source: string
}

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function registrable(domain: string): string | null {
  const p = parseDomain(domain, { allowPrivateDomains: false })
  if (!p.domain || p.isIp) return null
  return p.domain.toLowerCase()
}

async function fetchTrancoTop(n: number): Promise<string[]> {
  const pinPath = join(root, 'data', 'tranco-top100k.json')
  if (existsSync(pinPath)) {
    const pinned = loadJson<{ domains: string[]; count: number }>(pinPath)
    if (pinned.domains.length >= n) return pinned.domains.slice(0, n)
  }

  const zipPath = join(tmpdir(), 'tranco-top-1m-legit.csv.zip')
  const res = await fetch('https://tranco-list.eu/top-1m.csv.zip')
  if (!res.ok || !res.body) throw new Error(`Tranco fetch failed: ${res.status}`)
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(zipPath))
  const csv = execFileSync('unzip', ['-p', zipPath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const domains: string[] = []
  for (const line of csv.split(/\r?\n/)) {
    if (!line) continue
    const domain = line.split(',')[1]?.trim().toLowerCase()
    if (!domain) continue
    domains.push(domain)
    if (domains.length >= n) break
  }

  writeFileSync(
    pinPath,
    `${JSON.stringify({
      version: 1,
      source: 'https://tranco-list.eu/top-1m.csv.zip',
      pinnedAt: TODAY,
      count: domains.length,
      domains,
    })}\n`,
    'utf8',
  )
  return domains
}

async function fetchUniversities(): Promise<string[]> {
  const url =
    'https://raw.githubusercontent.com/Hipo/university-domains-list/master/world_universities_and_domains.json'
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Hipo fetch failed: ${res.status}`)
  const data = (await res.json()) as Array<{ domains?: string[] }>
  const out = new Set<string>()
  for (const uni of data) {
    for (const d of uni.domains ?? []) {
      const r = registrable(d.toLowerCase())
      if (r) out.add(r)
    }
  }
  return [...out].sort()
}

/** Well-known company / brand domains (manually curated, not from disposable lists). */
function fortuneLikeDomains(): string[] {
  return [
    'apple.com',
    'microsoft.com',
    'amazon.com',
    'google.com',
    'meta.com',
    'facebook.com',
    'netflix.com',
    'tesla.com',
    'nvidia.com',
    'adobe.com',
    'salesforce.com',
    'oracle.com',
    'ibm.com',
    'intel.com',
    'cisco.com',
    'samsung.com',
    'sony.com',
    'toyota.com',
    'walmart.com',
    'target.com',
    'costco.com',
    'nike.com',
    'starbucks.com',
    'mcdonalds.com',
    'coca-cola.com',
    'pepsico.com',
    'jpmorganchase.com',
    'bankofamerica.com',
    'wellsfargo.com',
    'goldmansachs.com',
    'morganstanley.com',
    'visa.com',
    'mastercard.com',
    'paypal.com',
    'stripe.com',
    'shopify.com',
    'uber.com',
    'airbnb.com',
    'spotify.com',
    'twitter.com',
    'x.com',
    'linkedin.com',
    'github.com',
    'gitlab.com',
    'atlassian.com',
    'slack.com',
    'zoom.us',
    'dropbox.com',
    'box.com',
    'cloudflare.com',
    'akamai.com',
    'fastly.com',
    'vercel.com',
    'netlify.com',
    'heroku.com',
    'digitalocean.com',
    'linode.com',
    'ovh.com',
    'hetzner.com',
    'bbc.co.uk',
    'nytimes.com',
    'wsj.com',
    'reuters.com',
    'bloomberg.com',
    'cnn.com',
    'theguardian.com',
    'wikipedia.org',
    'mozilla.org',
    'apache.org',
    'debian.org',
    'ubuntu.com',
    'redhat.com',
    'canonical.com',
    'jetbrains.com',
    'figma.com',
    'notion.so',
    'asana.com',
    'monday.com',
    'hubspot.com',
    'zendesk.com',
    'twilio.com',
    'datadoghq.com',
    'snowflake.com',
    'databricks.com',
    'palantir.com',
    'openai.com',
    'anthropic.com',
    'huggingface.co',
  ].sort()
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })

  const allowlist = new Set(
    loadJson<{ domains: string[] }>(join(root, 'data', 'allowlist.json')).domains.map((d) =>
      d.toLowerCase(),
    ),
  )
  // Mailbox providers from allowlist that look like email domains (contain a dot or known)
  const mailboxProviders = [...allowlist]
    .filter((d) => d.includes('.') || ['edu', 'gov', 'mil'].includes(d))
    .filter((d) => !['edu', 'gov', 'mil'].includes(d))

  console.log('Fetching Tranco top', TRANCO_N)
  const tranco = await fetchTrancoTop(TRANCO_N)
  console.log('Fetching Hipo universities')
  const universities = await fetchUniversities()
  const companies = fortuneLikeDomains()

  const entries: CorpusEntry[] = []
  const seen = new Set<string>()

  function add(domain: string, source: string) {
    const r = registrable(domain) ?? domain.toLowerCase()
    if (!r || seen.has(r)) return
    // Skip public-suffix-only
    if (r === 'edu' || r === 'gov' || r === 'mil') return
    seen.add(r)
    entries.push({ domain: r, source })
  }

  for (const d of tranco) add(d, 'tranco-top100k')
  for (const d of universities) add(d, 'hipo-university-domains')
  for (const d of mailboxProviders) add(d, 'allowlist-mailbox-providers')
  for (const d of companies) add(d, 'fortune-like-curated')

  entries.sort((a, b) => a.domain.localeCompare(b.domain))

  const bySource: Record<string, number> = {}
  for (const e of entries) bySource[e.source] = (bySource[e.source] ?? 0) + 1

  const corpus = {
    version: 1,
    builtAt: TODAY,
    count: entries.length,
    sources: bySource,
    notes:
      'Independent of disposable blocklists. Tranco + Hipo universities + allowlisted mailbox providers + curated company domains. Used for false-positive scanning only.',
    domains: entries,
  }

  writeFileSync(join(outDir, 'legit-corpus.json'), `${JSON.stringify(corpus)}\n`, 'utf8')
  console.log(`Wrote legit corpus: ${entries.length} domains`, bySource)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
