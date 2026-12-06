# Changelog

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
