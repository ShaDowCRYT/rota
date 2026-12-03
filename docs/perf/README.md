# Saved proof files

This folder holds saved proof outputs that are checked into the repo. Raw k6 result files under `load-tests/results/` are not committed here.

| File | Date | Command that produced it | Notes |
| --- | --- | --- | --- |
| `feed-explain.md` | 2026-11-24 | SQL seed/count/EXPLAIN run against a real PostgreSQL database during Phase 2 feed work (see file for exact query and cursor). | Shows EXPLAIN ANALYZE before and after the `(team_id, created_at DESC, id DESC)` index. |
| `../proofs/slice-8b-verify-output.txt` | 2026-11-27 (file date in repo history) | `node scripts/verify.mjs` (captured during slice 8b verification) | Saved verify output; rerun verify for current branch state. |

## Proof scripts (outputs not saved in `docs/perf`)

These scripts produce real-database/real-Redis evidence when run locally. Save their terminal output here when you run them.

| Script | Command | What it proves |
| --- | --- | --- |
| `server/scripts/billing-pipeline-check.ts` | `cd server; npx tsx scripts/billing-pipeline-check.ts --quick` or `--full` | Billing pipeline, webhook/idempotency behavior, amount mismatch produces no ledger rows. |
| `server/scripts/lifecycle-check.ts` | `cd server; npx tsx scripts/lifecycle-check.ts --quick` or `--full` | Renewal, notices, restriction, reconciliation with fake provider and real Postgres/Redis. |
| `server/scripts/push-check.ts` | `cd server; npx tsx scripts/push-check.ts --quick` or `--full` | Push quiet-hours, mute, dedupe, invalid-token handling with fake Expo provider. |
| `server/scripts/shard-check.ts` | `cd server; npx tsx scripts/shard-check.ts --quick` or `--full` | Two-shard routing/isolation when `SHARD_B_URL` is set. |
| `server/scripts/seed-activity.ts` | `cd server; npx tsx scripts/seed-activity.ts --team <team-uuid>` | Seeds 10,000+ activity records for feed/pagination/load evidence. |

## Load test

| Artifact | Date | Command | Notes |
| --- | --- | --- | --- |
| `load-tests/feed-200vu.js`, `load-tests/run.ps1` | n/a (scripts) | `.\load-tests\run.ps1` (after setting `BASE_URL`, `EMAIL`, `PASSWORD`, `TEAM_ID`) | k6 200 VU feed test. Results go to `load-tests/results/` (not committed by this task). |
