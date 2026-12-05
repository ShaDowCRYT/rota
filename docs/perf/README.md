# Saved proof files

This folder holds saved proof outputs that are checked into the repo. Raw k6 result files live under `load-tests/results/` (see the load-test section below).

## Files in this folder

| File | Date | Command that produced it | Notes |
| --- | --- | --- | --- |
| `feed-explain.md` | 2026-11-24 | SQL seed/count/EXPLAIN run against a real PostgreSQL database during Phase 2 feed work (exact query and cursor are in the file). | Shows EXPLAIN ANALYZE before/after the `(team_id, created_at DESC, id DESC)` index, the identical keyset ordering, and a 10,000-row count. |
| `billing-pipeline-proof-2026-11-27.txt` | 2026-11-27 | `cd server; npx tsx scripts/billing-pipeline-check.ts --full` | Billing webhook/idempotency/ledger proof. Honest note: this was run on 2026-11-27, before the Phase 6 shard directory change. |
| `db-row-counts-2026-12-04.txt` | 2026-12-04 | Neon SQL Editor: count queries for `devices`, `shifts`, `activity_events`, `ledger_entries` | Row counts read from the database on 2026-12-04. This was a database console, not a terminal command. |
| `server-tests-2026-12-04.txt` | 2026-12-04 | `cd server; npm test` (Vitest) | 44 test files passed, 343 tests passed. |
| `app-tests-2026-12-04.txt` | 2026-12-04 | `cd app; npm test` (Vitest) | 29 test files passed, 150 tests passed. |
| `shard-proof-2026-12-05.txt` | 2026-12-05 | `cd server; npx tsx scripts/shard-check.ts --full` | Two-shard proof. `shard_check_summary` shows `step1` through `step8` all `PASS`, and the final line is `shard_check_result: PASS`. The step-7 `Team not found (404)` is the expected cross-shard result. |
| `README.md` | 2026-12-05 | n/a (index) | This index of saved proof files. |

## Proof scripts

These scripts produce real-database/real-Redis evidence when run locally. The table says whether the output is saved in this folder.

| Script | Command | What it proves | Output saved? |
| --- | --- | --- | --- |
| `server/scripts/billing-pipeline-check.ts` | `cd server; npx tsx scripts/billing-pipeline-check.ts --quick` or `--full` | Billing pipeline, webhook/idempotency behavior, amount mismatch produces no ledger rows, rebuild matches live state. | Yes: `billing-pipeline-proof-2026-11-27.txt` (`--full`). |
| `server/scripts/lifecycle-check.ts` | `cd server; npx tsx scripts/lifecycle-check.ts --quick` or `--full` | Renewal, notices, restriction, reconciliation with fake provider and real Postgres/Redis. | No. This is the BILL-8 gap. |
| `server/scripts/push-check.ts` | `cd server; npx tsx scripts/push-check.ts --quick` or `--full` | Push quiet-hours, mute, dedupe, invalid-token handling with fake Expo provider. | No. This is the PUSH-5 gap. |
| `server/scripts/shard-check.ts` | `cd server; npx tsx scripts/shard-check.ts --quick` or `--full` | Two-shard routing/isolation when `SHARD_B_URL` is set. | Yes: `shard-proof-2026-12-05.txt` (`--full`). |
| `server/scripts/seed-activity.ts` | `cd server; npx tsx scripts/seed-activity.ts --team <team-uuid>` | Seeds 10,000+ activity records for feed/pagination/load evidence. | Covered by the count in `feed-explain.md` (10,000) and `db-row-counts-2026-12-04.txt` (70,142). |

## Load test

The measured runs use the local load-test PostgreSQL database, local Docker Redis, and a local Node.js server.

| Artifact | Date | Command | Notes |
| --- | --- | --- | --- |
| `load-tests/REPORT.template.md` | n/a | Written from the runs below | Filled report: cache off/on 200 VUs, latency, throughput, error rate, DB query counts, and the remote first attempt. |
| `load-tests/feed-200vu.js`, `load-tests/run.ps1` | n/a (scripts) | `.\load-tests\run.ps1` (after setting `BASE_URL`, `EMAIL_PREFIX`, `USER_COUNT`, `VUS`, `TEAM_ID`, `PASSWORD`) | k6 200 VU feed test. |
| `load-tests/results/first-attempt-hotspot-cache-off.json` | not recorded in the JSON | k6 run described in `load-tests/REPORT.template.md` (remote Neon, before the fix) | First attempt, cache off. |
| `load-tests/results/first-attempt-hotspot-cache-on.json` | not recorded in the JSON | k6 run described in `load-tests/REPORT.template.md` (remote Neon, before the fix) | First attempt, cache on. |
| `load-tests/results/baseline-cache-off-20vu.json` | not recorded in the JSON | k6 20 VU local reproduction (see `load-tests/REPORT.template.md`) | Local reproduction of the shared-token 429 problem. |
| `load-tests/results/local-cache-off-200vu.json` | not recorded in the JSON | `k6 run load-tests/feed-200vu.js` with `RUN_NAME=local-cache-off-200vu` | Measured run, cache off: p95 73.0 ms, 0.00% errors. |
| `load-tests/results/local-cache-on-200vu.json` | not recorded in the JSON | `k6 run load-tests/feed-200vu.js` with `RUN_NAME=local-cache-on-200vu` | Measured run, cache on: p95 44.0 ms, 0.00% errors. |

The load-test result JSON files do not contain a run date, so no date is invented here.
