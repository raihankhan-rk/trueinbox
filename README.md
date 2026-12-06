# trueinbox

Detect disposable, temporary and throwaway email addresses with **near-zero false positives**. Offline-first, explainable verdicts — never a bare boolean as the primary API.

```bash
pnpm add trueinbox
# or: npm i trueinbox / bun add trueinbox
```

```ts
import { isDisposable, check } from 'trueinbox'

isDisposable('x@10minutemail.com') // true — sync, offline, **list-only**

const r = await check('x@new-temp.xyz', { mx: true })
// r.verdict: 'disposable' | 'relay' | 'invalid' | 'ok'
// r.confidence: 'certain' | 'likely'
// r.reasons: structured evidence
```

Works in Node, Bun, Deno and edge runtimes for the offline path. Optional MX checks use `trueinbox/node` (or an injected resolver).

**Signup flows should prefer `check()` with MX enabled.** `isDisposable` is intentionally list-only (fast, edge-safe). Services like generator.email / emailfake.com rotate short-lived domains (often expired real domains) onto shared burner MX faster than any static list can track — the MX layer is what catches those.

## Verdicts

| Verdict      | Meaning                                                                |
| ------------ | ---------------------------------------------------------------------- |
| `disposable` | Domain (or MX) matched curated throwaway infrastructure                |
| `relay`      | Privacy relay (Apple HME, Firefox Relay, SimpleLogin, addy.io, DDG, …) |
| `invalid`    | Input failed pragmatic syntax / hostname checks                        |
| `ok`         | Allowlisted or unknown — not flagged                                   |

**Privacy relays are not disposable.** Someone using Hide My Email or Firefox Relay is protecting their inbox, not burning a signup. They get verdict `relay` so you can set policy separately (e.g. allow relays, block throwaways).

Confidence:

- `certain` — curated domain / relay / allowlist / typo / syntax hit
- `likely` — weak signals only (MX match on known burner hosts, no MX, NXDOMAIN, unmatched MX, or DNS failure). Weak signals never produce `certain`.

Reason codes of note (0.2.0+):

- `typo_domain` — provider misspelling (`gmial.com`); verdict stays `disposable` so blockers keep working
- `nxdomain` / `no_mx` / `mx_lookup_failed` — distinct MX-layer outcomes (fail-open as `ok`/`likely`)

## Why false positives are hard to create

1. **Allowlist precedence** — Gmail, Outlook, Yahoo, iCloud, Proton, Zoho, Fastmail, Tuta, major ISPs/regionals, privacy providers (Posteo, mailbox.org, cock.li, …), plus `edu` / `gov` / `mil` can never be flagged disposable.
2. **Shared-infrastructure denylist** — FreeDNS/No-IP/DuckDNS/free-hosting/free-subdomain _parents_ (e.g. `mooo.com`, `usa.cc`) are never listed; only specific burner children may be.
3. **Exact disposable match by default** — parent/registrable walk applies only to `wildcard-disposable.json` (services that mint subdomains). Stops FPs like `basil.nowhere.org`.
4. **CI collision guards** — disposable entries are checked against allowlist, relays, shared parents, and a pinned Tranco top-10k snapshot. Collisions fail CI unless justified in `data/exceptions.json`.
5. **Independent FP scan** — `pnpm eval:fp` covers Tranco 100k + universities + real-address corpora (kernel/Enron-seed/SpamAssassin-seed) + a pinned Tranco 1M sample. Untriaged hits fail CI.
6. **Live + holdout eval** — harvest recall, holdout precision, and gated multi-source holdout recall.
7. **No SMTP probing** — we never talk to recipient servers.

Wrongly flagged? Open an issue with the [wrongly flagged domain](.github/ISSUE_TEMPLATE/wrongly-flagged-domain.md) template.

## API

### `isDisposable(email): boolean`

Sync convenience over the **offline disposable domain set** (plus typo list). Relays, allowlisted domains, invalid input, and unknowns all return `false`. It does **not** resolve MX. Use it for coarse filters and edge runtimes; do not treat it as complete coverage against rotating burner domains.

### `check(email, options?): Promise<CheckResult>`

Full verdict with evidence. Discriminated union — illegal states are unrepresentable in TypeScript. An MX-only hit returns `verdict: 'disposable'` with `confidence: 'likely'` (never `certain`).

```ts
const r = await check('alias@mozmail.com')
if (r.verdict === 'relay') {
  console.log(r.reasons[0].provider) // "Firefox Relay"
}
```

Options:

- `mx?: boolean` — enable MX layer (requires Node entry or `mxResolver`)
- `mxResolver?: (domain) => Promise<string[]>` — injectable for tests / edge
- `mxTimeoutMs?: number` — soft timeout (default `2500`; `0` disables). On timeout → `ok`/`likely` + `mx_lookup_failed`

```ts
import { check } from 'trueinbox/node'
await check('x@brand-new.xyz', { mx: true })
```

## Detection layers

1. **Offline (sync)** — normalize (trim, lowercase domain, IDN → punycode), validate, then match allowlist → relay → typo → disposable (exact, plus wildcard parents). Lookups are `Set`-backed (O(1) average).
2. **Relay classification** — separate list; never folded into `disposable`.
3. **Optional MX** — resolve MX (with timeout) and match known disposable mail hosts. Catches brand-new domains on burner infrastructure. NXDOMAIN / no MX / errors → `ok` + `likely` with distinct reason codes.

## Data

| File                              | Role                                               |
| --------------------------------- | -------------------------------------------------- |
| `data/disposable.json`            | Curated throwaway domains                          |
| `data/relay.json`                 | Privacy relay domains + provider labels            |
| `data/allowlist.json`             | Never-flag domains / suffixes                      |
| `data/mx-hosts.json`              | Known disposable MX hostnames                      |
| `data/wildcard-disposable.json`   | Parents whose subdomains are also disposable       |
| `data/typo-domains.json`          | Provider misspellings (`typo_domain` reason)       |
| `data/shared-infrastructure.json` | FreeDNS/DDNS/free-subdomain parents never listed   |
| `data/force-remove.json`          | Wrong classifications stripped from upstream       |
| `data/exceptions.json`            | Justified Tranco collisions (real temp-mail sites) |
| `data/decisions.json`             | Audit log of removals/additions                    |
| `data/tranco-top.json`            | Pinned Tranco top-10k for CI guards                |

Refresh / evaluate:

```bash
pnpm data:update           # fetch gated sources, dedupe, sorted output
pnpm data:guard            # CI collision checks
pnpm eval:harvest          # pull live temp-mail domains (network)
pnpm eval:build-legit      # rebuild independent legit corpus (network)
pnpm eval:build-real-corpora
pnpm eval:all              # curated + live recall + FP scan + holdout + holdout-recall
```

A weekly GitHub Action runs `data:update` and opens a PR (never auto-merges).

### Sources & licenses

- [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) — **CC0-1.0** (primary)
- Curated secondaries (gated, not wholesale): [7c/fakefilter](https://github.com/7c/fakefilter), emailondeck, unkn0w, MattKetmo, castle — see [NOTICE](./NOTICE)
- Tranco top list — pinned CI snapshot only (not a runtime signal)

Domain counts and provenance live in `data/provenance.json`. See [CHANGELOG.md](./CHANGELOG.md) for 0.2.0 measurement notes in PRs.

## Measured accuracy

Numbers below are real measurements from this repo’s eval harness (dates noted). Prefer these over marketing claims. Re-run `pnpm eval:all` / `pnpm measure` after data changes; the latest PR for 0.2.0 reports holdout recall, FP counts, package size, and MX latency.

### Blind fresh-domain check (2026-12-06, before list additions)

Reporter harvested live addresses from temp-mail sites and checked them against the branch **before** the four misses were added to `manual-disposable`. MX via `dns.google`.

| Metric                | Result                                                           |
| --------------------- | ---------------------------------------------------------------- |
| Distinct live domains | **21**                                                           |
| List-only recall      | **17/21 = 81%**                                                  |
| List + MX recall      | **20/21 = 95%**                                                  |
| Total miss            | `emailnox.live` (mohmal.com) — self-hosted `mx1–5.emailnox.live` |

### Independent FP scan

CI fails on untriaged hits across:

- Tranco top 100k + Hipo universities + mailbox providers
- Pinned real-address domains (kernel MAINTAINERS / Enron-seed / SpamAssassin-seed)
- Pinned Tranco 1M sample (eval-flagged domains + deterministic hash sample)

### Bundle & latency

Measured with `pnpm measure` after build. Core runtime dependency: **tldts** only (PSL + IDN).

## Contributing

```bash
pnpm install
pnpm test
pnpm check
```

- Prefer fixing false positives over chasing recall.
- Keep data files sorted and deterministic.
- Add eval cases when you change classification behavior.
- Python clients may read the same `data/*.json` files later; keep schemas stable.

## License

MIT — see [LICENSE](./LICENSE).
