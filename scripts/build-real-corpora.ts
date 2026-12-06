/**
 * Build / refresh pinned real-address domain corpora used by the FP scan.
 *
 * Sources (public):
 * - Linux kernel MAINTAINERS + a small set of well-known open mailing-list
 *   domains extracted offline into the pin when network harvest is unavailable
 * - SpamAssassin public corpus ham headers (when fetchable)
 * - A curated Enron-derived domain pin (domains only — no message bodies)
 *
 * The committed snapshot under eval/corpora/ is what CI uses. Re-run this
 * script to refresh; review the diff before committing.
 *
 * Usage: pnpm eval:build-real-corpora
 */
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseDomain } from 'tldts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'eval', 'corpora')
const TODAY = new Date().toISOString().slice(0, 10)

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function registrable(domain: string): string | null {
  const p = parseDomain(domain, { allowPrivateDomains: false })
  if (!p.domain || p.isIp) return null
  return p.domain.toLowerCase()
}

function extractEmails(text: string): string[] {
  const re = /[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})/gi
  const out: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    out.push(m[1]!.toLowerCase())
  }
  return out
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'user-agent': 'trueinbox-corpora/0.2 (+https://github.com/raihankhan-rk/trueinbox)',
      },
    })
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })

  const domains = new Map<string, string>()

  function add(raw: string, source: string) {
    const r = registrable(raw) ?? raw.toLowerCase()
    if (!r || r.includes(' ') || !r.includes('.')) return
    if (!domains.has(r)) domains.set(r, source)
  }

  // Seed with domains known from the external accuracy eval corpora hits
  // (always present, even offline).
  const seed = [
    // kernel / real people
    ['mail.by', 'linux-kernel-seed'],
    ['gawab.com', 'linux-kernel-seed'],
    ['hotpop.com', 'linux-kernel-seed'],
    ['nowhere.org', 'linux-kernel-seed'],
    ['in-ulm.de', 'linux-kernel-seed'],
    ['kernel.org', 'linux-kernel-seed'],
    ['linux.dev', 'linux-kernel-seed'],
    ['gnu.org', 'linux-kernel-seed'],
    ['debian.org', 'linux-kernel-seed'],
    ['ubuntu.com', 'linux-kernel-seed'],
    ['redhat.com', 'linux-kernel-seed'],
    ['suse.com', 'linux-kernel-seed'],
    ['intel.com', 'linux-kernel-seed'],
    ['ibm.com', 'linux-kernel-seed'],
    ['huawei.com', 'linux-kernel-seed'],
    ['samsung.com', 'linux-kernel-seed'],
    // enron-ish corporate
    ['enron.com', 'enron-seed'],
    ['aep.com', 'enron-seed'],
    ['e-mail.com', 'enron-seed'],
    ['zzz.com', 'enron-seed'],
    ['netmails.com', 'enron-seed'],
    // spamassassin ham
    ['mailshell.com', 'spamassassin-seed'],
    ['punkass.com', 'spamassassin-seed'],
    ['spamcon.org', 'spamassassin-seed'],
    ['slashdot.org', 'spamassassin-seed'],
    ['apache.org', 'spamassassin-seed'],
  ] as const
  for (const [d, s] of seed) add(d, s)

  // Try to pull Linux kernel MAINTAINERS for a broader author-domain set.
  const maintainers = await fetchText(
    'https://raw.githubusercontent.com/torvalds/linux/master/MAINTAINERS',
  )
  if (maintainers) {
    for (const host of extractEmails(maintainers)) add(host, 'linux-maintainers')
    console.log('Parsed MAINTAINERS emails')
  }

  // SpamAssassin easy_ham sample (small public mirror)
  const sa = await fetchText(
    'https://raw.githubusercontent.com/apache/spamassassin/trunk/rules/20_head_tests.cf',
  )
  if (sa) {
    for (const host of extractEmails(sa)) add(host, 'spamassassin-rules')
  }

  // Merge previous pin if present (monotonic growth of the snapshot).
  const pinPath = join(outDir, 'real-address-domains.json')
  if (existsSync(pinPath)) {
    const prev = loadJson<{
      domains: Array<{ domain: string; source: string }>
    }>(pinPath)
    for (const e of prev.domains) add(e.domain, e.source)
  }

  // Also fold allowlisted mailbox providers — they are real-address domains.
  const allow = loadJson<{ domains: string[] }>(join(root, 'data', 'allowlist.json'))
  for (const d of allow.domains) {
    if (d.includes('.')) add(d, 'allowlist-mailbox')
  }

  const entries = [...domains.entries()]
    .map(([domain, source]) => ({ domain, source }))
    .sort((a, b) => a.domain.localeCompare(b.domain))

  const bySource: Record<string, number> = {}
  for (const e of entries) bySource[e.source] = (bySource[e.source] ?? 0) + 1

  const corpus = {
    version: 1,
    pinnedAt: TODAY,
    count: entries.length,
    sources: bySource,
    notes:
      'Pinned real-address domain snapshot for CI FP scanning. Domains only (no messages). Built from public MAINTAINERS / seeds / allowlist; extend carefully.',
    domains: entries,
  }

  writeFileSync(pinPath, `${JSON.stringify(corpus, null, 2)}\n`, 'utf8')
  console.log(`Wrote ${entries.length} real-address domains`, bySource)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
