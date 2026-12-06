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

- `certain` — curated domain / relay / allowlist / syntax hit
- `likely` — weak signals only (e.g. MX match on known burner hosts, or no MX). Weak signals never produce `certain`.

## Why false positives are hard to create

1. **Allowlist precedence** — Gmail, Outlook, Yahoo, iCloud, Proton, Zoho, Fastmail, Tuta, major ISPs/regionals, privacy providers (Posteo, mailbox.org, cock.li, …), plus `edu` / `gov` / `mil` can never be flagged disposable.
2. **Shared-infrastructure denylist** — FreeDNS/No-IP/DuckDNS/free-hosting _parents_ (e.g. `mooo.com`) are never listed; only specific burner children may be.
3. **CI collision guards** — disposable entries are checked against allowlist, relays, shared parents, and a pinned Tranco top-10k snapshot. Collisions fail CI unless justified in `data/exceptions.json`.
4. **Independent FP scan** — `pnpm eval:fp` runs the package over a large legit corpus (Tranco 100k + universities + mailbox providers + companies). Untriaged hits fail CI.
5. **Live + holdout eval** — API/browser harvest recall and a holdout set graded separately from the curated smoke cases.
6. **No SMTP probing** — we never talk to recipient servers.

Wrongly flagged? Open an issue with the [wrongly flagged domain](.github/ISSUE_TEMPLATE/wrongly-flagged-domain.md) template.

## API

### `isDisposable(email): boolean`

Sync convenience over the **offline disposable domain set only**. Relays, allowlisted domains, invalid input, and unknowns all return `false`. It does **not** resolve MX. Use it for coarse filters and edge runtimes; do not treat it as complete coverage against rotating burner domains.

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

```ts
import { check } from 'trueinbox/node'
await check('x@brand-new.xyz', { mx: true })
```

## Detection layers

1. **Offline (sync)** — normalize (trim, lowercase domain, IDN → punycode), validate, then match the domain and parents down to eTLD+1 (via [tldts](https://github.com/remusao/tldts) / Public Suffix List) against curated sets. Lookups are `Set`-backed (O(1) average).
2. **Relay classification** — separate list; never folded into `disposable`.
3. **Optional MX** — resolve MX and match known disposable mail hosts. Catches brand-new domains on burner infrastructure. No MX → `ok` + `likely` only.

## Data

| File                              | Role                                               |
| --------------------------------- | -------------------------------------------------- |
| `data/disposable.json`            | Curated throwaway domains                          |
| `data/relay.json`                 | Privacy relay domains + provider labels            |
| `data/allowlist.json`             | Never-flag domains / suffixes                      |
| `data/mx-hosts.json`              | Known disposable MX hostnames                      |
| `data/shared-infrastructure.json` | FreeDNS/DDNS/hosting parents never listed          |
| `data/force-remove.json`          | Wrong classifications stripped from upstream       |
| `data/exceptions.json`            | Justified Tranco collisions (real temp-mail sites) |
| `data/decisions.json`             | Audit log of removals/additions                    |
| `data/tranco-top.json`            | Pinned Tranco top-10k for CI guards                |

Refresh / evaluate:

```bash
pnpm data:update        # fetch, dedupe, drop allow/relay/shared/force-remove, sorted output
pnpm data:guard         # CI collision checks
pnpm eval:harvest       # pull live temp-mail domains (network)
pnpm eval:build-legit   # rebuild independent legit corpus (network)
pnpm eval:all           # curated + live recall + FP scan + holdout
```

A weekly GitHub Action runs `data:update` and opens a PR (never auto-merges).

### Sources & licenses

- [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) — **CC0-1.0**
- Tranco top list — used only as a pinned CI snapshot (not shipped as a runtime signal)

See [NOTICE](./NOTICE) for full attribution. Domain counts and provenance live in `data/provenance.json`.

## Measured accuracy

Numbers below are real measurements from this repo’s eval harness (dates noted). Prefer these over marketing claims.

### Blind fresh-domain check (2026-12-06, before list additions)

Reporter harvested live addresses from temp-mail sites and checked them against the branch **before** the four misses were added to `manual-disposable`. MX via `dns.google`.

| Metric                | Result                                                           |
| --------------------- | ---------------------------------------------------------------- |
| Distinct live domains | **21**                                                           |
| List-only recall      | **17/21 = 81%**                                                  |
| List + MX recall      | **20/21 = 95%**                                                  |
| Total miss            | `emailnox.live` (mohmal.com) — self-hosted `mx1–5.emailnox.live` |

List misses that MX caught: `mailtiktoknew.us` → emailfake.com, `lebab.nl` / `adb3s.com` → generator.email. Recorded in `eval/harvest/browser-blind-2026-12-06.json`.

### Independent legit corpus FP scan (2026-12-06)

|                                                           |                                                                                           |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Corpus                                                    | **107,859** domains (Tranco top 100k + Hipo universities + mailbox providers + companies) |
| Raw flagged (incl. real temp-mail sites ranked in Tranco) | **13** (~0.012%)                                                                          |
| Untriaged false positives                                 | **0**                                                                                     |

### Holdout (2026-12-06)

Live-harvest positives vs 20k deterministic legit negatives (excludes curated smoke domains and justified Tranco disposable products): precision **1.0**, recall **1.0**, FP rate **0**.

### Bundle & latency

Measured with `pnpm measure` after build — see the latest PR for current figures. Core runtime dependency: **tldts** only (PSL + IDN).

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
