# Changelog

## 0.4.0 — 2026-12-08

Accuracy and docs polish from an independent fresh benchmark of 0.3.1 / main.

### Detection

- **`mx.smtp.dev` demoted**: smtp.dev sells custom-domain hosting, so the host is not exclusive. Matching `smtp.dev` / `mx.smtp.dev` is **moderate at most** (cannot return `disposable` alone) unless the checked domain is the provider’s own `smtp.dev` / `*.smtp.dev` or the MX uses an `mx.smtp.dev.<domain>` infix. Regression: `whiteinet.click` (live VPN), `kompot69.ru`, `a3software.com` → not disposable. Known mail.tm / mail.gw burners remain on the static list.
- **`mail.akses.email` seed**: Indonesian temp-mail MX covering **142/278** never-seen burners in the fresh benchmark. Exact host only (parent `akses.email` uses Cloudflare email routing — not fingerprinted). Exclusivity: **0** hits in pinned `legit-mx` (2906), `eval:fp-mx` fixture, Tranco top-100k / legit-corpus domain sets; **0** live MX hits across Tranco 50k–100k (800), real-address (799), and Tranco-1M sample (1500).
- **`mb1p.com` / `m1bp.com`**: kept as intentional seeds (also in `shared-mx` so the infra builder skips them; legacy seed path still matches). Documented exclusivity: 0 pinned-legit / live-sample hits; **11** flags in a ~130k real-world set were all parked/for-sale.

### Docs / API

- README rewritten: quick start, verdict meanings, false-alarm table with measured denominators, offline vs DNS / DoH, latency (cold p95 ~0.75 s DoH, warm &lt;1 ms), FAQ, contributing / report-a-false-alarm.
- Public API stays minimal: `check` / `isDisposable` (+ `trueinbox/node`, `trueinbox/doh`).

### CI

- Rulebook coverage for smtp.dev moderate-only, akses seed, Cloudflare non-fingerprint, and static-list mail.tm / mail.gw.

## 0.3.1 — 2026-12-07

Fixes from independent 0.3.0 / 0.3.1 re-benchmarks (MX false positives, subdomain regression, unreachable `suspicious`, latency docs, pack size).

### Detection

- **Stricter MX fingerprint**: clusters must be exclusive vs a pinned legit MX snapshot; shared hosting / spam gateways / registrar mail excluded via expanded `shared-mx.json`. Non-exclusive host matches are moderate (and omitted from shipped `infra.json`).
- **Primary-MX seed rule**: curated `mx-hosts` seeds are `strong` only when they are among the lowest-preference MX records (or no mainstream provider is primary). A burner seed that appears only as a backup behind Google / Microsoft 365 / Zoho / Fastmail / Proton / iCloud / Yahoo is `moderate` and cannot disposable alone. Regression: `pnm.ac.id`.
- **Restored exclusive burner infra** (0 legit flags across ~475k in the re-benchmark): `mail.donthateanyone.com`, IPs `87.98.164.155` / `159.195.62.192`, `mail.annnekkk.com`, `email-fake.com`, `mx.smtp.dev`, `mx.trashmailr.com` (also matches `mx.trashmailr.com.<domain>`).
- **Reserved IPs rejected** structurally (loopback / private / link-local / CGNAT / multicast) in builder + runtime — fixes `127.0.0.1` fingerprint hits.
- **Parent-domain matching restored** against the static disposable list (0.1.0 behaviour), with allowlist still winning and shared-infrastructure parents never matching.
- **Relay MX infrastructure**: SimpleLogin / addy.io custom domains classify as `relay` (`data/relay-mx.json`), not disposable.
- **`suspicious` reachable**: second weak heuristic (`lexical`) + existing `tld_prior`; rulebook test included.
- Static FP removals: `gaggle.net`, `vfemail.net`, `c2.hu`, `xmail.com`, plus ambiguous Tranco entries (`privacy.net`, `email.net`, `mijnhva.nl`, …). `33mail.com` moved to **relay**.

### Performance / pack

- Parallel MX-host A lookups; process-wide DNS cache with positive TTL and **~5 min negative TTL** (NODATA / NXDOMAIN / error; respects SOA minimum when DoH provides it).
- DoH maps SERVFAIL to `error` (fail-open), not `nodata`.
- Cold DoH p95 on unseen legit domains is about **0.8–0.9 s** under the 1.5 s budget (resolver-bound); warm repeats in-process are typically **&lt;1 ms** when cached. Mixed-run p95 around **187 ms** reflected the previous 30 s negative-cache window.
- Compact `infra.json`; npm `files` ships `dist/` only (data embedded once via tsup splitting across `index` / `doh` / `node`).

### CI

- In-sample MX FP regression gate (`pnpm eval:fp-mx`, 716 Tranco benchmark FPs).
- **Rotating out-of-sample gate** (`pnpm eval:fp-mx-live` / `.github/workflows/fp-mx-live.yml`): date-seeded Tranco ranks 100k–1M slice resolved live via DoH.
- Subdomain parent-walk recall fixture (≥95% of sampled 0.1.0 hits).

## 0.3.0 — 2026-12-06

Modular, signal-based detector (pluggable evidence + deterministic combiner) so newly minted burner domains can be caught via MX-host / MX-IP fingerprints without relying only on fixed lists.

### Architecture

- Detection refactored into pluggable **signals** (`allowlist`, `relay`, `typo`, `static_domain`, `infra_mx`, `infra_ip`, optional weak heuristics) returning typed `Evidence`.
- Single deterministic **combiner**: allowlist always wins; `disposable` + `certain` only from static/typo list; `disposable` + `likely` needs ≥1 strong signal (MX fingerprint) or ≥2 moderate signals from different families; weak signals alone yield at most the new `suspicious` verdict; DNS errors fail open.
- Injectable **DNS client** (`trueinbox/node`, `trueinbox/doh`, or custom via `network.dns`), total network budget default **1500ms**, optional `cache`.
- Legacy `mxResolver` / `mxTimeoutMs` still accepted; public `check` / `isDisposable` call sites stay 2–3 lines.

### Data

- New `data/infra.json` — MX-host + MX-IP fingerprint (clusters of ≥3 known burners), built by `pnpm data:build-infra`.
- New `data/shared-mx.json` — shared-provider / forwarding / parking / mainstream MX exclusions used by the fingerprint builder and matcher.
- `harvester/` scaffold (not published): scrape adapters, aggregate open lists, cluster, FP gate, daily Actions workflow that opens a **data PR only** (never npm publish).

### CI / eval

- Rulebook tests (`tests/rulebook/*`) for combiner behaviour and API contracts.
- Pinned DNS-snapshot FP gate (`pnpm eval:fp-dns`) over legit corpora with recorded MX.
- Temporal / future-domain recall regression (`pnpm eval:temporal`) — train/fingerprint time-split proxy must stay ≥ 50%.

### Compatibility

- Additive: new verdict `suspicious`, reason `suspicious_signals` / `disposable_mx_ip`, options `network` / `heuristics` / `cache` / `signals`, export `trueinbox/doh`.
- Existing inputs keep prior behaviour unless intentionally improved by the stronger fingerprint + shared-MX exclusions.

## 0.2.0 — 2026-12-06

Accuracy and API hardening after an external eval of 0.1.0 (static holdout recall 0%, parent-match FPs, missing burner MX hosts, MX confidence/timeout gaps).

### Data

- Multi-source gated ingest: primary `disposable-email-domains` plus curated secondaries (`7c/fakefilter`, emailondeck, unkn0w, MattKetmo, castle). Curated-only domains require ≥2-source agreement; Tranco top-100k requires an `exceptions.json` entry. Large aggregators are not imported wholesale.
- Added verified missed brands (`temp-mail.io`, `firstmail.ltd`, `tempm.com`, `getnada.net`, `freedomainmail.com`, …).
- Added `add5000.com` and 40+ DNS-verified burner MX hosts from holdout clusters (0 Tranco MX hits).
- Removed / allowlisted false positives: `mail.by`, `gawab.com`, `hotpop.com`, `express.net.ua`, `infocom.zp.ua`, `kd2.org`, `punkass.com`, `in-ulm.de`, `nowhere.org`, `e-mail.com`.
- Free-subdomain parents (`usa.cc`, `cu.cc`, `flu.cc`, …) moved to `shared-infrastructure.json` (consistent with `mooo.com`).
- New `typo-domains.json` for provider misspellings (`gmial.com`, `hotmial.com`, …).

### Logic

- Parent-domain disposable matching restricted to `wildcard-disposable.json`; other disposable entries match the email hostname exactly.
- New reason code `typo_domain` (verdict still `disposable` so signup blockers keep working).
- MX: `mxTimeoutMs` (default `2500`), distinct `nxdomain` / `no_mx` / `mx_lookup_failed` reasons, unmatched MX confidence demoted from `certain` → `likely`. Fail-open on DNS errors documented.

### CI / eval

- FP scan extended to pinned real-address domains and a Tranco 1M sample (eval-flagged + hash sample).
- New `pnpm eval:holdout-recall` against pinned multi-source / brand holdout positives.

### Compatibility

- Additive reason codes and options; existing `check()` / `isDisposable` call sites keep working.
- Behavioural change: unmatched MX is now `likely` (was `certain`); parent matches no longer fire for non-wildcard disposable entries.
