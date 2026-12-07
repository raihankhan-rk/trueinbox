/**
 * Lightweight pre-build check that data files exist and are well-formed.
 * Domains are imported as JSON directly by the library (bundled by tsup).
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data')

const required = [
  'disposable.json',
  'relay.json',
  'allowlist.json',
  'mx-hosts.json',
  'provenance.json',
  'shared-infrastructure.json',
  'force-remove.json',
  'exceptions.json',
  'wildcard-disposable.json',
  'typo-domains.json',
  'infra.json',
  'shared-mx.json',
  'relay-mx.json',
] as const

for (const file of required) {
  const path = join(dataDir, file)
  if (!existsSync(path)) {
    console.error(`Missing ${file}. Run pnpm data:update first.`)
    process.exit(1)
  }
  JSON.parse(readFileSync(path, 'utf8'))
}

console.log('data compile check OK')
