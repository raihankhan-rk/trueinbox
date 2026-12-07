# GitHub Actions contract (harvester)

Suggested workflow: `.github/workflows/harvester.yml`

## Requirements

- **Schedule:** daily (`cron: '17 6 * * *'`) + `workflow_dispatch`
- **Permissions:** `contents: write`, `pull-requests: write`
- **Must NOT:** `npm publish`, tag releases, or merge without review
- **Must:** open or update a PR titled `data: harvester refresh YYYY-MM-DD`

## Steps (sketch)

1. Checkout + `pnpm install --frozen-lockfile`
2. `pnpm harvester:harvest || true` (tolerate partial provider failures)
3. `pnpm harvester:aggregate`
4. `pnpm data:build-infra` (refresh fingerprint from proposed disposable set)
5. `pnpm harvester:cluster && pnpm harvester:gate`
6. If `harvester/out/proposed-disposable.json` differs from `data/disposable.json`:
   - copy gated outputs into a branch `data/harvester-YYYYMMDD`
   - `gh pr create` with a diff summary (added / removed / new clusters)
   - label `needs-human-review` for expansion clusters; harvest-provenance-only may use `automerge-candidate`
7. Upload `harvester/out/` as a workflow artifact (7-day retention)

## Delta guard

Abort the PR (comment + fail job) if:

- removals > 20% of current disposable set, or
- a single run’s _expansion_ additions > 5% of current set

## Secrets

Use the default `GITHUB_TOKEN` only. Never print tokens. No npm tokens in this workflow.
