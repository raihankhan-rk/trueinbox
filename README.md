# trueinbox

Disposable / temporary / throwaway email detection. Very lightweight, near-zero false alarms, one-line install, two or three lines to use.

```bash
npm i trueinbox
# or: pnpm add trueinbox / bun add trueinbox
```

```ts
import { check } from 'trueinbox'

const r = await check('user@maybe-temp.xyz')
// r.verdict: 'ok' | 'disposable' | 'relay' | 'suspicious' | 'invalid'
// r.confidence: 'certain' | 'likely'
// r.reasons: structured evidence
```

For rotating burner domains (new hostnames on known temp-mail MX), enable infrastructure checks:

```ts
import { check } from 'trueinbox/node' // or 'trueinbox/doh' in browsers / edge

const r = await check('user@brand-new.xyz', { mx: true })
if (r.verdict === 'disposable') {
  // block or challenge
}
```

`isDisposable(email)` remains available as a **sync, offline, list-only** convenience. Prefer `check()` for signup flows.

## Verdicts

| Verdict      | Meaning                                                                |
| ------------ | ---------------------------------------------------------------------- |
| `ok`         | Allowlisted or unknown — not flagged                                   |
| `disposable` | Domain or exclusive burner MX/IP matched throwaway infrastructure      |
| `relay`      | Privacy relay (Apple HME, Firefox Relay, SimpleLogin, addy.io, DDG, …) |
| `suspicious` | Weak corroborating signals only — challenge, don’t hard-block          |
| `invalid`    | Input failed pragmatic syntax / hostname checks                        |

**Privacy relays are not disposable.** Someone using Hide My Email is protecting their inbox, not burning a signup. Use `relay` for separate policy.

Confidence:

- `certain` — curated domain / relay / allowlist / typo / syntax only
- `likely` — infrastructure MX/IP fingerprint (or degraded DNS). Never `certain` from network alone

Combiner (hard guarantees): allowlist / relay / syntax short-circuit; `disposable` + `certain` only from the static / typo list; `disposable` + `likely` needs ≥1 **strong** signal or ≥2 **moderate** signals from different families; a single moderate signal alone stays `ok`; weak heuristics alone yield at most `suspicious`; DNS errors fail open.

## False-alarm guarantees (measured)

Only numbers measured in-repo or from the attached independent benchmarks of published releases:

| Gate / study                                                | Sample                                            | Result                                                          |
| ----------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------- |
| Fresh main re-benchmark — Tranco MX-only disposable (0.3.1) | **220k** domains                                  | **7** (0.003%); **0 confirmed live-mailbox FPs** after triage   |
| Fresh real / university MX disposable (0.3.1)               | **10,318**                                        | **1** confirmed FP (`pnm.ac.id`, fixed by primary-MX seed rule) |
| In-sample MX FP regression CI (`pnpm eval:fp-mx`)           | **716** pinned Tranco FPs                         | hard cap **≤5** / rate **≤0.01%**                               |
| Rotating live Tranco MX gate (`pnpm eval:fp-mx-live`)       | date-seeded ranks **100k–1M**, default **n=2000** | hard cap **≤2** / rate **≤0.01%**                               |
| Static Tranco 100k (earlier external check of 0.1.0)        | **100k**                                          | **0** false disposables (13 hits were known temp-mail)          |
| `mb1p.com` / `m1bp.com` seeds in ~**130k** real-world set   | **11** flags                                      | all **parked / for-sale** (acceptable; not live mailboxes)      |

0.4.0 specifically demotes `mx.smtp.dev` so custom-domain customers of smtp.dev (e.g. confirmed live `whiteinet.click`) cannot be marked `disposable` from that MX alone. Known mail.tm / mail.gw burners stay on the static list.

Wrongly flagged? Open an issue with the [wrongly flagged domain](.github/ISSUE_TEMPLATE/wrongly-flagged-domain.md) template (see FAQ below).

## Offline vs DNS modes

| Mode                 | Import           | Network        | What it catches                                  |
| -------------------- | ---------------- | -------------- | ------------------------------------------------ |
| Offline (default)    | `trueinbox`      | none           | Static disposable list, typos, relays, allowlist |
| Node DNS             | `trueinbox/node` | OS resolver    | + exclusive burner MX host / MX IP fingerprints  |
| DoH (browser / edge) | `trueinbox/doh`  | DNS-over-HTTPS | same fingerprints without Node `dns`             |

```ts
import { check } from 'trueinbox/doh'

await check('x@brand-new.xyz', { mx: true })
```

Options of note: `mx`, `network.dns`, `network.timeoutMs` (default **1500**), `cache`, `heuristics`.

## Latency

Independent DoH re-benchmark on never-queried legit domains (default 1.5 s budget):

| Case            | p95          | Notes                                                  |
| --------------- | ------------ | ------------------------------------------------------ |
| Cold path       | **~0.75 s**  | Resolver-bound; ~0.8 s on the 0.3.1 400-domain DoH run |
| Warm cache hits | **&lt;1 ms** | In-process DNS answer cache                            |

Offline `isDisposable` / list-only `check` is microseconds on a warm V8 isolate.

## Package size & dependencies

- Target published pack **≤ ~180 KB**; CI `pnpm measure` reports embedded data sizes.
- Runtime dependency: **tldts** only (PSL / IDN). No other runtime deps.

## FAQ

**Should signup forms use `isDisposable` or `check`?**  
Use `check` with `{ mx: true }` (via `/node` or `/doh`). `isDisposable` is list-only and will miss brand-new domains on known burner MX.

**Why did a domain with `mx.smtp.dev` not get blocked?**  
smtp.dev hosts custom domains for real businesses. That MX is a **moderate** signal only (needs corroboration), unless the address is on `smtp.dev` itself or uses an `mx.smtp.dev.<domain>` infix. mail.tm / mail.gw remain on the static list.

**What about Cloudflare Email Routing?**  
Never fingerprinted (`*.mx.cloudflare.net` is on the shared-MX denylist). Seeds like `mail.akses.email` are exact-host only so the Cloudflare-fronted parent is not treated as burner infra.

**Are parked domains on `mb1p.com` / `m1bp.com` a problem?**  
Those hosts are intentional burner seeds. They had **0** hits in the pinned legit-MX snapshot and live Tranco/real-address samples we checked; the **11** hits in a ~130k real-world set were parked/for-sale, not active mailboxes.

## Contributing / report a false alarm

```bash
pnpm install
pnpm test
pnpm check          # typecheck, lint, format, tests, build, data guard, eval suite
```

- Prefer fixing false positives over chasing recall.
- Add a rulebook test under `tests/rulebook/` for every behaviour change.
- Keep data files sorted; document MX seed exclusivity in `data/infra.json` / `data/decisions.json`.
- **False alarm:** [wrongly flagged domain](.github/ISSUE_TEMPLATE/wrongly-flagged-domain.md) with the domain, MX hosts if known, and why it is a real mailbox.
- **Missed burner:** open an issue with the domain + MX; exclusive seeds need 0 hits across legit corpora + `eval:fp-mx` (+ live Tranco when possible).

## License

MIT — see [LICENSE](./LICENSE).
