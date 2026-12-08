/**
 * Re-harvest akses.email's public temp-mail domain menu and refresh
 * data/akses-domains.json (+ optional merge into manual-disposable / disposable).
 *
 * akses.email Premium sells custom/private domains (MX + TXT verify), so
 * mail.akses.email must stay moderate-only at runtime. Recall for the public
 * menu is preserved by listing these domains statically.
 *
 * Usage:
 *   pnpm data:harvest-akses           # write data/akses-domains.json
 *   pnpm data:harvest-akses --merge   # also merge into manual-disposable + disposable
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = join(root, 'data')
const TODAY = new Date().toISOString().slice(0, 10)
const MERGE = process.argv.includes('--merge')
const UA = 'trueinbox-akses-harvest/0.4 (+https://github.com/raihankhan-rk/trueinbox)'

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' } })
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`)
  return res.text()
}

async function searchDomains(q: string): Promise<string[]> {
  const url = `https://akses.email/api/domains/search?q=${encodeURIComponent(q)}`
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json' },
  })
  if (!res.ok) return []
  const data = (await res.json()) as { domains?: string[] }
  return (data.domains ?? []).map((d) => d.toLowerCase())
}

function parseMenu(html: string): string[] {
  const m = html.match(/data-domains="([^"]+)"/)
  if (!m?.[1]) return []
  return m[1]
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean)
}

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (true) {
      const i = next++
      if (i >= items.length) return
      out[i] = await fn(items[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()))
  return out
}

async function main(): Promise<void> {
  const html = await fetchText('https://akses.email/')
  const found = new Set(parseMenu(html))

  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('')
  const digraphs: string[] = []
  for (const a of 'abcdefghijklmnopqrstuvwxyz') {
    for (const b of 'abcdefghijklmnopqrstuvwxyz') digraphs.push(`${a}${b}`)
  }
  const queries = [
    ...alphabet,
    'id',
    'my',
    'web',
    'biz',
    'ai',
    'com',
    'cap',
    'mail',
    'temp',
    'otp',
    ...digraphs,
  ]

  const batches = await mapPool(queries, 20, searchDomains)
  for (const list of batches) for (const d of list) found.add(d)

  const domains = [...found].sort()
  const outPath = join(dataDir, 'akses-domains.json')
  writeJson(outPath, {
    version: 1,
    updatedAt: TODAY,
    source: 'https://akses.email',
    method:
      'Homepage data-domains menu + GET /api/domains/search?q= (public tier). Premium custom domains are intentionally NOT harvested.',
    notes:
      'mail.akses.email is moderate-only at runtime (custom-domain hosting). These static entries preserve public-menu recall.',
    count: domains.length,
    domains,
  })
  console.log(`Wrote ${domains.length} domains → data/akses-domains.json`)

  if (!MERGE) {
    console.log('Tip: re-run with --merge to union into manual-disposable.json + disposable.json')
    return
  }

  const manualPath = join(dataDir, 'manual-disposable.json')
  const disposablePath = join(dataDir, 'disposable.json')
  if (!existsSync(manualPath) || !existsSync(disposablePath)) {
    throw new Error('missing manual-disposable.json or disposable.json')
  }
  const manual = loadJson<{ version?: number; domains: string[]; updatedAt?: string }>(manualPath)
  const disposable = loadJson<{
    version?: number
    domains: string[]
    updatedAt?: string
    count?: number
  }>(disposablePath)

  const beforeManual = manual.domains.length
  const beforeDisp = disposable.domains.length
  manual.domains = [...new Set([...manual.domains, ...domains])].sort()
  manual.updatedAt = TODAY
  disposable.domains = [...new Set([...disposable.domains, ...domains])].sort()
  disposable.updatedAt = TODAY
  if (typeof disposable.count === 'number') disposable.count = disposable.domains.length

  writeJson(manualPath, manual)
  writeJson(disposablePath, disposable)
  console.log(
    `Merged: manual ${beforeManual}→${manual.domains.length}, disposable ${beforeDisp}→${disposable.domains.length}`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
