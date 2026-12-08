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
// r.verdict: 'disposable' | 'relay' | 'invalid' | 'suspicious' | 'ok'
// r.confidence: 'certain' | 'likely'
// r.reasons: structured evidence
```

Works in Node, Bun, Deno and edge runtimes for the offline path. Optional MX / infra checks use `trueinbox/node`, `trueinbox/doh`, or an injected DNS client.

**Signup flows should prefer `check()` with MX enabled.** `isDisposable` is intentionally list-only (fast, edge-safe). Services like generator.email / emailfake.com rotate short-lived domains onto shared burner MX faster than any static list can track — the infrastructure fingerprint is what catches those.

## Verdicts

| Verdict      | Meaning                                                                |
| ------------ | ---------------------------------------------------------------------- |
| `disposable` | Domain (or burner MX fingerprint) matched throwaway infrastructure     |
| `relay`      | Privacy relay (Apple HME, Firefox Relay, SimpleLogin, addy.io, DDG, …) |
| `suspicious` | Weak corroborating signals only — challenge, don’t hard-block (0.3.0+) |
| `invalid`    | Input failed pragmatic syntax / hostname checks                        |
| `ok`         | Allowlisted or unknown — not flagged                                   |

**Privacy relays are not disposable.** Someone using Hide My Email or Firefox Relay is protecting their inbox, not burning a signup. They get verdict `relay` so you can set policy separately (e.g. allow relays, block throwaways).

Confidence:

- `certain` — curated domain / relay / allowlist / typo / syntax hit only
- `likely` — infrastructure MX/IP fingerprint match (or degraded DNS). Never `certain` from network alone.

Combiner rules (0.3.0): allowlist always wins; `disposable`/`certain` only from the static list; `disposable`/`likely` needs one strong signal (MX fingerprint) or two moderate signals from different families; weak heuristics alone → `suspicious`; DNS errors fail open.

Reason codes of note:

- `typo_domain` — provider misspelling (`gmial.com`); verdict stays `disposable`
- `disposable_mx` / `disposable_mx_ip` — fingerprint hits (host or IP cluster)
- `suspicious_signals` — weak-only evidence
- `nxdomain` / `no_mx` / `mx_lookup_failed` — distinct MX-layer outcomes (fail-open)

## Why false positives are hard to create

1. **Allowlist precedence** — Gmail, Outlook, Yahoo, iCloud, Proton, Zoho, Fastmail, Tuta, major ISPs/regionals, privacy providers (Posteo, mailbox.org, cock.li, …), plus `edu` / `gov` / `mil` can never be flagged disposable.
2. **Shared-infrastructure denylist** — FreeDNS/No-IP/DuckDNS/free-hosting/free-subdomain _parents_ (e.g. `mooo.com`, `usa.cc`) are never listed; only specific burner children may be.
3. **Parent disposable matching** — listed disposable parents match children again (0.1.0 / 0.3.1), but shared-infrastructure parents never do, and allowlist always wins first.
4. **CI collision guards** — disposable entries are checked against allowlist, relays, shared parents, and a pinned Tranco top-10k snapshot. Collisions fail CI unless justified in `data/exceptions.json`.
5. **Independent FP scan** — `pnpm eval:fp` covers Tranco 100k + universities + real-address corpora + Tranco 1M sample. Untriaged hits fail CI. MX layer also has a pinned out-of-sample regression gate (`pnpm eval:fp-mx`).
6. **Live + holdout eval** — harvest recall, holdout precision, gated multi-source holdout recall, subdomain parent-walk recall.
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

- `mx?: boolean` — enable infrastructure (MX host / MX IP) signals
- `network?: { dns?, timeoutMs? }` — injectable `DnsClient` + total budget (default **1500ms**)
- `cache?: CacheStore` — optional DNS answer cache across checks
- `heuristics?: boolean` — weak signals only (at most `suspicious`)
- `mxResolver` / `mxTimeoutMs` — deprecated aliases still accepted

```ts
import { check } from 'trueinbox/node'
await check('x@brand-new.xyz', { mx: true })

// Optional DoH (edge / custom resolvers)
import { check as checkDoh } from 'trueinbox/doh'
await checkDoh('x@brand-new.xyz', { mx: true })
```

## Detection layers

1. **Offline signals** — normalize → allowlist → relay → typo → static disposable (exact + parent/registrable walk; shared-infrastructure parents skipped).
2. **Network signals** (`mx: true`) — relay MX infrastructure first (SimpleLogin / addy.io custom domains → `relay`), then exclusive MX host/IP fingerprint under a time budget. Curated MX seeds are **strong** only when they are the primary (lowest-preference) MX — a backup seed behind Google / Microsoft 365 / Zoho / Fastmail / Proton / iCloud / Yahoo is moderate and cannot disposable alone. Fail-open on DNS errors. A lookups are parallel; DNS answers use a process-wide TTL cache by default (~5 min for negative answers).
3. **Optional weak heuristics** (`tld_prior` + `lexical`) — never disposable alone; may yield `suspicious`.
4. **Combiner** — deterministic evidence → verdict (see Confidence above).

## Data

| File                              | Role                                               |
| --------------------------------- | -------------------------------------------------- |
| `data/disposable.json`            | Curated throwaway domains                          |
| `data/relay.json`                 | Privacy relay domains + provider labels            |
| `data/allowlist.json`             | Never-flag domains / suffixes                      |
| `data/mx-hosts.json`              | Seed disposable MX hostnames                       |
| `data/infra.json`                 | Exclusive MX-host + MX-IP fingerprint              |
| `data/shared-mx.json`             | Mainstream / hosting / forwarding MX exclusions    |
| `data/relay-mx.json`              | Privacy-relay MX hosts (custom-domain → `relay`)   |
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
pnpm data:build-infra      # rebuild MX host/IP fingerprint
pnpm data:guard            # CI collision checks
pnpm eval:harvest          # pull live temp-mail domains (network)
pnpm eval:fp-dns           # pinned DNS-snapshot FP gate
pnpm eval:fp-mx            # in-sample 716 Tranco MX FP regression
pnpm eval:fp-mx-live       # rotating date-seeded Tranco 100k–1M live DoH gate
pnpm eval:temporal         # future-domain recall ≥ 50%
pnpm eval:all              # curated + live + FP + holdout + DNS FP
```

A weekly GitHub Action runs `data:update` and opens a PR (never auto-merges). The **harvester** daily workflow (see `harvester/`) scrapes / aggregates candidates and opens a **data review PR only** — it never publishes to npm. Harvester code is not part of the published package. The **MX FP live** workflow (`.github/workflows/fp-mx-live.yml`) runs on PRs / main / daily schedule and is required for release confidence.

### Sources & licenses

- [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) — **CC0-1.0** (primary)
- Curated secondaries (gated, not wholesale): [7c/fakefilter](https://github.com/7c/fakefilter), emailondeck, unkn0w, MattKetmo, castle — see [NOTICE](./NOTICE)
- Tranco top list — pinned CI snapshot only (not a runtime signal)

Domain counts and provenance live in `data/provenance.json`. See [CHANGELOG.md](./CHANGELOG.md) for 0.2.0 measurement notes in PRs.

## Measured accuracy

Numbers below are real measurements from this repo’s eval harness (dates noted). Prefer these over marketing claims. Re-run `pnpm eval:all` / `pnpm measure` after data changes; PRs for 0.2.0 / 0.3.0 report holdout recall, temporal MX recall, FP counts (incl. DNS snapshot), package size, and MX latency with denominators.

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

Independent DoH re-benchmark (2026-12-07, Cloudflare/Google, default 1.5 s budget, 400 never-queried Tranco domains):

| Case                             | p50    | p95            | Notes                                                                        |
| -------------------------------- | ------ | -------------- | ---------------------------------------------------------------------------- |
| Cold legit (c=1)                 | ~72 ms | **~0.8–0.9 s** | Resolver-bound; budget clips the tail                                        |
| Same domains repeated in-process | ~12 ms | ~187 ms        | Mixed; NODATA/no-MX were only cached 30 s before 0.3.1’s ~5 min negative TTL |
| Cache hits only                  | —      | **&lt;1 ms**   | Warm process cache                                                           |

Do **not** treat a tiny same-host sample (~88 ms p95) as the cold-path number — cold p95 on unseen domains is ~0.8–0.9 s.

Published pack ships `dist/` only; JSON data is embedded once in the shared chunk (`index` / `doh` / `node` share it).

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
