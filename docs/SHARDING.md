# Rota Sharding Design

## Shard key: `team_id`

All team-scoped operational data (`teams`, `memberships`, `shifts`, `swap_requests`, `activity_events`, `subscriptions`, `ledger_entries`, `webhook_events`, `payments`) is sharded by `team_id`.

Why `team_id`:
- Almost every API request is scoped to a single team (`/teams/:teamId/...`), so routing by `team_id` keeps a team's shifts, swaps, members, activity, and billing together on one database.
- Cross-team joins are never needed in normal app traffic.
- Global identity and lookup data (`users`, `refresh_tokens`, `devices`, `settings`, `plans`, `invites`, `idempotency_keys`, `notification_log`, `user_teams`, `team_shards`) stays on the global primary database (`shard 0`).
- No shard-group table has a foreign key referencing a global-group table (verified via `grep -rn REFERENCES server/drizzle`).

## Directory table (`team_shards`)

`team_shards (team_id uuid primary key, shard smallint not null, created_at timestamptz)` lives in the global database.

- **New teams:** Assigned `shard = fnv1a32(teamId) mod SHARD_COUNT` (`2` when `SHARD_B_URL` is configured, `1` otherwise). The shard-group rows (`teams`, `memberships`) are written first on the target shard, then `team_shards` and `user_teams` are written on the global database (`onConflictDoNothing`).
- **Lookups (`getShardFor(teamId)`):** Reads `team_shards`, cached in a small in-process `Map` (5-minute TTL) and in Redis (1-hour TTL). A missing row defaults to `shard 0`.
- **Single-shard mode:** When `SHARD_B_URL` is unset, `SHARD_COUNT = 1` and all teams route to `shard 0`.
- **Backfill:** `server/scripts/migrate.ts` idempotently inserts any existing teams into `team_shards` with `shard = 0`.

## Handling a very large ("hot") team

Because routing uses the `team_shards` directory rather than computing `fnv1a32` on every read, a single hot team can be moved to its own dedicated shard without changing any application code or re-hashing other teams:
1. Provision the new shard database and run the shard-group migrations on it.
2. Copy all rows for that `team_id` across the shard tables to the new shard.
3. Update the team's `shard` number in `team_shards` and invalidate the directory cache.

## Queries that became harder

1. **Listing a user's teams (`GET /teams`):** `user_teams` gives the `team_id` list on the global DB, then each `team_id` is resolved through `getShardForRead(teamId)` to fetch team names and roles.
2. **Anything across teams:** Cross-team queries cannot run as a single SQL `JOIN`. They must fan out with `forEachShard` and merge results in application code.
3. **Billing maintenance across shards:** Renewal checks, grace-period notices, restriction transitions, and stale-payment reconciliation scan every configured shard via `forEachShard`, then run per-team transactions on the team's own shard.
4. **Reporting / analytics:** Global counts or revenue summaries across all teams require aggregating per shard (or exporting to an analytics store) rather than a single `SELECT`.

## Two-shard proof

`docs/perf/shard-proof-2026-12-05.txt` is the saved two-shard run. It was produced on 2026-12-05 with:

```powershell
cd server
npx tsx scripts/shard-check.ts --full
```

Every step shows PASS (`shard_check_summary` has `step1` through `step8` all `PASS`, and the final line is `shard_check_result: PASS`). The proof includes cross-shard isolation (`step2_3`: each shard's `otherCounts` are all `0`) and a cross-shard request returning `step7_cross_shard_isolation: {"ownStatus":200,"crossShardStatus":404}`. The step-7 `Team not found (404)` error is the expected result, not a failure.
