# Changelog

## 0.3.1 — 2026-12-07

Fixes from an independent 0.3.0 benchmark (MX false positives, subdomain regression, unreachable `suspicious`, latency, pack size).

### Detection

- **Stricter MX fingerprint**: clusters must be exclusive vs a pinned legit MX snapshot; shared hosting / spam gateways / registrar mail excluded via expanded `shared-mx.json`. Non-exclusive host matches are moderate (and omitted from shipped `infra.json`).
- **Reserved IPs rejected** structurally (loopback / private / link-local / CGNAT / multicast) in builder + runtime — fixes `127.0.0.1` fingerprint hits.
- **Parent-domain matching restored** against the static disposable list (0.1.0 behaviour), with allowlist still winning and shared-infrastructure parents never matching.
- **Relay MX infrastructure**: SimpleLogin / addy.io custom domains classify as `relay` (`data/relay-mx.json`), not disposable.
- **`suspicious` reachable**: second weak heuristic (`lexical`) + existing `tld_prior`; rulebook test included.
- Static FP removals: `gaggle.net`, `vfemail.net`, `c2.hu`, `xmail.com`, plus ambiguous Tranco entries (`privacy.net`, `email.net`, `mijnhva.nl`, …). `33mail.com` moved to **relay**.

### Performance / pack

- Parallel MX-host A lookups; process-wide DNS cache with positive + negative TTL (default, no caller wiring).
- DoH maps SERVFAIL to `error` (fail-open), not `nodata`.
- Compact `infra.json`; npm `files` trimmed to runtime data only; tsup code-splitting for shared chunks.

### CI

- New out-of-sample MX FP regression gate (`pnpm eval:fp-mx`, 716 Tranco benchmark FPs).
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
