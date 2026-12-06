# trueinbox harvester (not published)

Daily self-updating data pipeline scaffold. **This folder is excluded from the npm package.**

It turns “fixed list” detection into a continuously refreshed dataset:

1. **Harvest** — scrape / poll temp-mail provider domain menus and APIs
2. **Aggregate** — pull curated open lists as _candidates_ (not truth)
3. **Resolve** — MX / A for candidates; build host & IP clusters (≥3 burners)
4. **Expand** — candidates sharing reviewed burner infra become expansion rows
5. **Gate** — drop allowlist / Tranco top-N / real-address corpus hits; delta guard
6. **PR** — open a review PR (never auto-publish to npm)

## Layout

```
harvester/
  README.md                 ← this file
  adapters/                 ← one small module per provider
  scripts/
    harvest.ts              ← orchestrate adapters
    aggregate.ts            ← fetch open lists
    cluster.ts              ← MX/IP clustering + shared-mx exclusion
    gate.ts                 ← FP / delta guards
    open-pr.ts              ← create data PR via gh (manual merge)
  workflow.md               ← GitHub Actions contract
```

## Local dry-run

```bash
pnpm harvester:harvest      # best-effort; providers may bot-block datacenter IPs
pnpm harvester:aggregate
pnpm harvester:cluster
pnpm harvester:gate
```

Outputs land in `harvester/out/` (gitignored). Promoting data into `data/` is a human-reviewed PR.

## What stays out of the client library

Crawling, CT/certstream, NRD downloads, ASN DBs, SMTP probing, website fetching, ML training. The published package only reads static JSON and does ≤2 DNS round-trips.
