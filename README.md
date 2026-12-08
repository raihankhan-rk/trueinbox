# trueinbox

Disposable / temporary / throwaway email detection. Very lightweight, near-zero false alarms, one-line install, two or three lines to use.

```bash
npm i trueinbox
# or: pnpm add trueinbox / bun add trueinbox
```

**0.4.0 is not on npm yet** (this release is merged on `main` only). Until it is published, install from git or wait for the npm release. After publish, the line above installs 0.4.0+. The `trueinbox/doh` and `trueinbox/node` entry points require **≥ 0.4.0**.

### Recommended (catches new burners)

DNS-over-HTTPS works on **Node and edge/browsers**. Enable MX fingerprints so brand-new domains on known temp-mail infrastructure are caught — including hostnames that are **not** on the static list yet:

```ts
import { check } from 'trueinbox/doh'

const r = await check('user@airmailable.click', { mx: true })
// r.verdict === 'disposable'
// r.confidence === 'likely'          // MX fingerprint (mailnesia.com), not the static list
// r.reasons[0].code === 'disposable_mx'

// Well-known listed burner (static list; confidence certain even with mx:true):
const listed = await check('user@mailinator.com', { mx: true })
// listed.verdict === 'disposable', listed.confidence === 'certain'
```

On Node you can use the OS resolver instead: `import { check } from 'trueinbox/node'`.

### Offline / list-only

The main entry is **list-only** (no DNS unless you inject `network.dns`). Fast, but it will miss brand-new hostnames that are not yet on the static list:

```ts
import { check, isDisposable } from 'trueinbox'

isDisposable('x@10minutemail.com') // true — sync, offline, list-only
const r = await check('x@10minutemail.com') // disposable/certain from the static list
```

`check(..., { mx: true })` from the main entry throws with guidance to import `trueinbox/doh` or `trueinbox/node` (or pass `network.dns`).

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

Numbers below are from [BENCHMARKS.md](./BENCHMARKS.md) (independent re-benchmark of 0.3.1 / 0.4.0 and in-repo CI gates):

| Gate / study                                     | Sample                                | Result                                                                                    |
| ------------------------------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Fresh Tranco MX-only (0.3.1)                     | **220k**                              | **1 confirmed** (`whiteinet.click`) + **1 probable** (`kompot69.ru`), both fixed in 0.4.0 |
| Fresh real-world MX flags                        | **130,374**                           | **11** flags, all parked / suspended / unverifiable                                       |
| In-sample MX FP regression (`pnpm eval:fp-mx`)   | **716**                               | Cap **≤5** / **≤0.01%**                                                                   |
| Rotating live Tranco MX (`pnpm eval:fp-mx-live`) | ranks **100k–1M**, default **n=2000** | Cap **≤2** / **≤0.01%**                                                                   |

0.4.0 demotes custom-domain hosts (`mx.smtp.dev`, `mail.akses.email`) so they cannot return `disposable` alone. Public akses.email temp domains are on the static list (`data/akses-domains.json`); refresh with `pnpm data:harvest-akses`.

Wrongly flagged? Open an issue with the [wrongly flagged domain](.github/ISSUE_TEMPLATE/wrongly-flagged-domain.md) template.

## Offline vs DNS modes

| Mode                | Import           | Network        | What it catches                                  |
| ------------------- | ---------------- | -------------- | ------------------------------------------------ |
| Offline / list-only | `trueinbox`      | none           | Static disposable list, typos, relays, allowlist |
| DoH (Node + edge)   | `trueinbox/doh`  | DNS-over-HTTPS | + burner MX host / MX IP fingerprints            |
| Node DNS            | `trueinbox/node` | OS resolver    | same fingerprints via `dns.promises`             |

Options of note: `mx`, `network.dns`, `network.timeoutMs` (default **1500**), `cache`, `heuristics`.

## Latency

| Case                                  | p95          | Notes                                 |
| ------------------------------------- | ------------ | ------------------------------------- |
| Cold DoH, never-queried legit domains | **~0.75 s**  | Resolver-bound under the 1.5 s budget |
| Repeat in-process                     | **~120 ms**  | Mixed cached / uncached answers       |
| Cache hits with **no** DNS lookup     | **&lt;1 ms** | Warm process answer cache only        |

Offline list-only `check` / `isDisposable` is microseconds on a warm V8 isolate.

## Package size & dependencies

- Published pack **~180 KB** (`npm pack`).
- Runtime dependency: **tldts** only (PSL / IDN).

## FAQ

**Should signup forms use `isDisposable` or `check`?**  
Import `check` from `trueinbox/doh` (or `/node`) with `{ mx: true }`. List-only mode misses brand-new hostnames on known burner MX.

**Why did a domain with `mx.smtp.dev` or `mail.akses.email` not get blocked?**  
Both sell custom-domain hosting. Those MX hosts are **moderate** alone. Provider brands and public temp domains stay on the static list; smtp.dev also allows strong matches for `mx.smtp.dev.<domain>` infix.

**What about Cloudflare Email Routing?**  
Never fingerprinted (`*.mx.cloudflare.net` is on the shared-MX denylist).

**Are parked domains on `mb1p.com` / `m1bp.com` a problem?**  
Intentional burner seeds. In the **130,374**-domain real-world pass, the **11** flags were parked / suspended / unverifiable — not confirmed live mailboxes.

## Contributing / report a false alarm

```bash
pnpm install
pnpm test
pnpm check          # typecheck, lint, format, tests, build, data guard, eval suite
pnpm data:harvest-akses --merge   # refresh akses.email public menu into disposable data
```

- Prefer fixing false positives over chasing recall.
- Add a rulebook test under `tests/rulebook/` for every behaviour change.
- Keep data files sorted; document MX seed policy in `data/infra.json` / `data/decisions.json`.
- **False alarm:** [wrongly flagged domain](.github/ISSUE_TEMPLATE/wrongly-flagged-domain.md).
- **Missed burner:** open an issue with the domain + MX.

## License

MIT — see [LICENSE](./LICENSE).
