# Benchmarks

Measured numbers used in the README. Prefer re-running the eval harness after data changes (`pnpm eval:fp-mx`, `pnpm eval:fp-mx-live`, `pnpm measure`).

## Independent re-benchmark of PR #7 / 0.4.0 head (`cfffc69` and follow-ups)

| Study                                                                       | Sample                                | Result                                                                                                                               |
| --------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Fresh Tranco MX-only disposable (0.3.1 baseline called out in re-benchmark) | **220k** domains                      | **1** confirmed false alarm: `whiteinet.click` via `mx.smtp.dev` (fixed in 0.4.0 by demoting smtp.dev)                               |
| Fresh real-world MX flags                                                   | **130,374** domains                   | **11** flags — all parked, suspended, or unverifiable (not confirmed live-mailbox FPs)                                               |
| `mail.akses.email` among never-seen burners (earlier main benchmark)        | **142 / 278**                         | Large recall cluster; host is **not** exclusive (Premium custom domains) — 0.4.0 keeps moderate-only MX + static public-menu domains |
| In-sample MX FP regression CI                                               | **716** pinned Tranco FPs             | Cap **≤5** / rate **≤0.01%**                                                                                                         |
| Rotating live Tranco MX gate                                                | ranks **100k–1M**, default **n=2000** | Cap **≤2** / rate **≤0.01%**                                                                                                         |

## Latency (DoH)

| Case                                   | p95          | Notes                                 |
| -------------------------------------- | ------------ | ------------------------------------- |
| Cold, never-queried legit domains      | **~0.75 s**  | Resolver-bound under the 1.5 s budget |
| Repeat in-process                      | **~120 ms**  | Mixed cached / uncached answers       |
| Cache hits that need **no** DNS lookup | **&lt;1 ms** | Warm process DNS answer cache only    |

## Package

Published pack target **~180 KB** (`npm pack`); runtime dependency **tldts** only.
