# Rota evidence

Strict status for every PRD requirement ID in `docs/Rota-PRD.md`. Statuses: **Met**, **Partly**, **Not met**. I marked Met only when I checked a file/test/script exists in the repo. Where proof is manual (phone/demo), I say so and include `screenshot or video: <add link>`.

## Evidence table

| ID | Status | Evidence (file or test) | Proof output / note |
| --- | --- | --- | --- |
| AUTH-1 | Met | `server/src/modules/auth/service.ts`, `server/src/modules/auth/routes.ts`, `server/src/modules/auth/auth.test.ts` | Test: `server/src/modules/auth/auth.test.ts`. Runtime DB proof: not saved in `docs/perf` in this task. |
| AUTH-2 | Partly | `server/src/modules/auth/googleService.ts`, `server/src/modules/auth/routes.ts`, `server/src/modules/auth/auth.test.ts`, `app/src/features/auth/googleSignIn.ts`, `app/src/features/auth/googleSignIn.test.ts` | Server/app tests exist; PRD check requires end-to-end on dev build. Manual proof: screenshot or video: <add link>. |
| AUTH-3 | Met | `server/src/lib/tokens.ts`, `app/src/features/auth/tokenStorage.ts`, `app/src/features/auth/tokenStorage.test.ts`, `server/src/modules/auth/auth.test.ts` | Tests checked. No AsyncStorage for tokens; AsyncStorage allowed only in `app/src/features/offline`. |
| AUTH-4 | Met | `server/src/lib/refreshToken.ts`, `server/src/modules/auth/service.ts`, `server/src/modules/auth/auth.test.ts` | `server/src/modules/auth/auth.test.ts` covers reuse/rotation/family revocation. |
| AUTH-5 | Met | `server/src/modules/auth/service.ts`, `server/src/modules/auth/routes.ts`, `server/src/modules/auth/auth.test.ts` | `server/src/modules/auth/auth.test.ts` covers logout-all/revocation behavior. |
| AUTH-6 | Partly | `server/src/modules/teams/service.ts`, `server/src/modules/teams/routes.ts`, `server/src/modules/teams/invites.test.ts`, `app/src/features/links/deepLinks.ts`, `app/src/features/links/deepLinks.test.ts` | Invite/deep-link code and tests exist; PRD check requires demo of invited user landing in correct team/role. Manual proof: screenshot or video: <add link>. |
| AUTH-7 | Met | `server/src/modules/auth/resetService.ts`, `server/src/modules/auth/reset.test.ts` | `server/src/modules/auth/reset.test.ts` covers single-use/expired reset token cases. |
| AUTH-8 | Met | `server/src/middleware/rateLimit.ts`, `server/src/middleware/rateLimit.test.ts`, `server/src/middleware/newRateLimits.test.ts` | Rate-limit tests checked for login/reset/invites and 429 behavior. |
| RBAC-1 | Met | `server/src/middleware/teamRole.ts`, `server/src/modules/shifts/routes.ts`, `server/src/modules/teams/permissions.test.ts` | `server/src/modules/teams/permissions.test.ts` includes Staff calling delete shift directly -> 403. |
| RBAC-2 | Met | `server/src/modules/teams/permissions.test.ts`, `server/src/db/shard.ts`, `server/src/db/shardDirectory.ts`, `server/scripts/shard-check.ts`, `docs/perf/shard-proof-2026-12-05.txt` | `docs/perf/shard-proof-2026-12-05.txt` (run 2026-12-05 with `cd server; npx tsx scripts/shard-check.ts --full`) shows for both shards `otherCounts` are all `0` (`step2_3_shard_isolation_and_flows`) and `step7_cross_shard_isolation: {"ownStatus":200,"crossShardStatus":404}`; final `shard_check_result: PASS`. Also `permissions.test.ts (79 tests)` and `shard.test.ts (8 tests)` pass in `server-tests-2026-12-04.txt`. |
| RBAC-3 | Met | `server/src/modules/teams/permissions.test.ts`, app role-aware UI in `app/src/features/**` | Server-side tests run without app; UI hiding is not relied on. Manual UI check: screenshot or video: <add link>. |
| CAL-1 | Met | `server/src/modules/shifts/routes.ts`, `server/src/modules/shifts/service.ts`, `server/src/modules/shifts/repository.ts`, `docs/perf/db-row-counts-2026-12-04.txt` | `docs/perf/db-row-counts-2026-12-04.txt` (Neon SQL Editor, 2026-12-04) shows `"what": "shifts", "rows": 69`, i.e. rows exist in the shifts table. |
| FEED-1 | Partly | `server/src/modules/activity/service.ts`, `server/src/modules/activity/repository.ts`, `server/src/modules/activity/feed.test.ts` | `docs/perf/server-tests-2026-12-04.txt` only shows the aggregate `feed.test.ts (5 tests)` pass, and `load-tests/REPORT.template.md` checks HTTP status only; no saved artifact proves "each event once". |
| FEED-2 | Met | `server/src/modules/activity/repository.ts`, `server/src/modules/activity/feed.test.ts`, `server/src/modules/activity/schema.ts` | `server/src/modules/activity/feed.test.ts` covers keyset/cursor behavior; `docs/perf/feed-explain.md` shows cursor query. |
| FEED-3 | Met | `server/drizzle/shard/0002_brief_slayback.sql` (index migration, referenced by perf doc), `docs/perf/feed-explain.md` | `docs/perf/feed-explain.md` (2026-11-24) contains EXPLAIN ANALYZE before/after and same ordering proof. |
| FEED-4 | Partly | `app/src/app/team/[teamId]/activity.tsx` (FlashList usage expected by project state), `app/package.json` | Code/dependency present; PRD requires demo. Manual proof: screenshot or video: <add link>. |
| FEED-5 | Partly | `app/src/features/activity/feedMerge.test.ts`, `app/src/features/activity/activityApi.test.ts`, activity screen implementation | Some helper tests exist; PRD requires demo and explicit duplicate-request-on-fast-scroll proof. Manual proof: screenshot or video: <add link>. |
| FEED-6 | Met | `server/scripts/seed-activity.ts`, `docs/perf/feed-explain.md`, `docs/perf/db-row-counts-2026-12-04.txt`, `load-tests/REPORT.template.md` | `docs/perf/feed-explain.md` (2026-11-24) says the count query "returned `10000`"; `docs/perf/db-row-counts-2026-12-04.txt` shows `"what": "activity_events", "rows": 70142`; `load-tests/REPORT.template.md` says "Target team had 10,000 seeded activity events." |
| SWAP-1 | Met | `server/src/modules/swaps/service.ts`, `server/src/modules/swaps/routes.ts`, `server/src/modules/swaps/rules.test.ts` | `server/src/modules/swaps/rules.test.ts` covers pending swap request creation. |
| SWAP-2 | Met | `server/src/modules/swaps/service.ts`, `server/src/modules/swaps/rules.test.ts` | Rules/service tests cover approve/reject and assignee change behavior; transaction in service. |
| SWAP-3 | Met | `server/src/modules/swaps/service.ts`, `server/src/modules/swaps/rules.test.ts` | Conflict/invalid swap cases covered by tests. |
| SWAP-4 | Partly | `app/src/features/swaps/optimistic.ts`, `app/src/features/swaps/optimistic.test.ts` | Optimistic cache/rollback unit behavior tested; PRD requires demo with server forced to fail. Manual proof: screenshot or video: <add link>. |
| SWAP-5 | Partly | `server/src/modules/swaps/service.ts`, `server/src/modules/notifications/enqueue.ts`, `server/src/modules/notifications/service.ts`, `server/src/modules/notifications/service.test.ts` | Feed event + notification job code/tests exist; end-to-end demo/artifact not saved here. |
| BILL-1 | Met | `server/src/db/schema/global.ts` (plans seed/migration area), `server/src/modules/billing/service.ts`, `server/src/modules/billing/proration.ts`, `server/src/modules/billing/proration.test.ts` | Plan cents/seat rules covered by code/tests; seed exists in migrations/schema setup. |
| BILL-2 | Met | `server/src/modules/billing/proration.ts`, `server/src/modules/billing/proration.test.ts` | `server/src/modules/billing/proration.test.ts` has 20 `it(...)` cases including required PRD examples/invariants. |
| BILL-3 | Met | `server/src/modules/billing/routes.ts`, `server/src/modules/billing/webhook.ts`, `server/src/modules/billing/worker.ts`, `server/src/modules/billing/webhook.test.ts`, `server/scripts/billing-pipeline-check.ts`, `docs/perf/billing-pipeline-proof-2026-11-27.txt`, `docs/perf/shard-proof-2026-12-05.txt` | `docs/perf/billing-pipeline-proof-2026-11-27.txt` (`--full`) shows the subscription becomes `webhook_x3_status: active` through webhook processing, a bad hash gives `bad_hash_stored: 0`, and an amount mismatch ends `amount_mismatch_status: failed` with `amount_mismatch_ledger_rows: 0` (run 2026-11-27, before Phase 6). Post-Phase-6 confirmation in `docs/perf/shard-proof-2026-12-05.txt` `step2_3_shard_isolation_and_flows`: each team's own shard shows `"subscriptionStatus":"active"` with `"payments":1,"ledger":1`, and the final line is `shard_check_result: PASS`. |
| BILL-4 | Met | `server/src/modules/billing/webhook.ts`, `server/src/modules/billing/worker.ts`, `server/src/modules/billing/webhook.test.ts`, `server/src/modules/billing/worker.test.ts`, `docs/perf/billing-pipeline-proof-2026-11-27.txt` | Tests plus `docs/perf/billing-pipeline-proof-2026-11-27.txt`: same event sent 3 times gives `webhook_x3_ledger_rows: 1` (`webhook_x3_status: active`), a concurrent burst keeps `webhook_race_ledger_rows: 1`, and a bad hash gives `bad_hash_stored: 0`. |
| BILL-5 | Met | `server/src/modules/billing/idempotency.ts`, `server/src/modules/billing/idempotency.test.ts`, `server/src/modules/billing/idempotency.behavior.test.ts`, `docs/perf/billing-pipeline-proof-2026-11-27.txt` | Idempotency behavior tests checked; `docs/perf/billing-pipeline-proof-2026-11-27.txt` shows 20 concurrent checkouts with one key give `checkout_race_200: 1` and `checkout_race_payment_rows: 1`. |
| BILL-6 | Met | `server/src/modules/billing/paymentApply.ts`, `server/src/modules/billing/repository.ts`, `server/scripts/rebuild-subscription.ts`, `server/scripts/billing-pipeline-check.ts`, `docs/BILLING.md`, `docs/perf/billing-pipeline-proof-2026-11-27.txt`, `docs/perf/shard-proof-2026-12-05.txt` | `docs/perf/billing-pipeline-proof-2026-11-27.txt` shows `rebuild_match: 1` and `trigger_ledger_entries_append_only_enabled: true` (run 2026-11-27, before Phase 6). Post-Phase-6 confirmation in `docs/perf/shard-proof-2026-12-05.txt` `step2_3_shard_isolation_and_flows`: `ownCounts` show `"payments":1,"ledger":1` on the team's own database with `"subscriptionStatus":"active"`, while `otherCounts` are all `0`; final line `shard_check_result: PASS`. |
| BILL-7 | Met | `server/src/modules/billing/service.ts`, `server/src/modules/teams/seats.ts`, `server/src/modules/billing/service.test.ts`, `server/src/modules/teams/invites.test.ts`/seat-related tests | Server seat-limit enforcement in code/tests; Starter/seat-cap checks present in billing/proration and service tests. |
| BILL-8 | Partly | `server/src/modules/billing/lifecycle.ts`, `server/src/modules/billing/maintenance.ts`, `server/src/modules/billing/lifecycle.test.ts`, `server/src/modules/billing/maintenance.test.ts`, `server/scripts/lifecycle-check.ts` | Tests and lifecycle-check script exist, but no saved output file in `docs/perf` shows the grace and restricted run. Not upgraded. Manual proof: screenshot or video: <add link>. |
| PUSH-1 | Met | `server/src/modules/devices/routes.ts`, `server/src/modules/devices/service.ts`, `server/src/db/schema/global.ts` (devices table), `app/src/features/push/pushRegistration.ts`, `app/src/features/push/pushRegistration.test.ts`, `docs/perf/db-row-counts-2026-12-04.txt` | `docs/perf/db-row-counts-2026-12-04.txt` (Neon SQL Editor, 2026-12-04) shows `"what": "devices", "rows": 1`, i.e. a row exists in the devices table. |
| PUSH-2 | Met | `server/src/modules/notifications/enqueue.ts`, `server/src/jobs/pushQueue.ts`, `server/src/modules/notifications/service.ts` | Notification sending is queued/background worker path; request enqueues after commit. |
| PUSH-3 | Met | `server/src/modules/notifications/service.ts`, `server/src/modules/notifications/service.test.ts`, `server/src/providers/push/expo.ts` | Service/test handle invalid token/device-not-registered deletion. |
| PUSH-4 | Partly | `app/src/features/push/notificationRouting.ts`, `app/src/features/push/notificationRouting.test.ts`, `app/app.config.js` | Routing tests exist; PRD requires tap demo on device/build. Manual proof: screenshot or video: <add link>. |
| PUSH-5 | Partly | `server/src/modules/settings/schema.ts`, `server/src/modules/notifications/service.ts`, `server/src/modules/notifications/service.test.ts` | Type toggles respected in code/tests; PRD requires muted type sends nothing demo/evidence. Manual proof: screenshot or video: <add link>. |
| PUSH-6 | Met | `server/src/modules/settings/quietHours.ts`, `server/src/modules/settings/quietHours.test.ts`, `server/src/modules/notifications/service.test.ts` | Quiet-hours tests include 2am/local timezone behavior. |
| SET-1 | Met | `server/src/db/schema/global.ts`, `server/src/modules/settings/service.ts`, `server/src/modules/settings/routes.ts`, `server/src/modules/settings/schema.ts` | Settings row/server-owned model implemented; schema/service tests exist. |
| SET-2 | Partly | `app/src/features/settings/settingsApi.ts`, `app/src/features/settings/settingsLogic.ts`, `server/src/modules/settings/routes.ts`, `docs/decisions/0032-app-push-settings-offline.md` | Decision records a manual foreground proof; PRD asks for demo with two devices. Manual proof: screenshot or video: <add link>. |
| SET-3 | Met | `server/src/modules/settings/service.ts`, `server/src/modules/settings/schema.ts`, `docs/ARCHITECTURE.md` | `docs/ARCHITECTURE.md` documents server-set timestamps, latest-write-wins, and offline overwrite weakness. |
| SET-4 | Partly | `app/src/features/settings/settingsLogic.ts`, `app/src/features/settings/settingsLogic.test.ts` | Optimistic merge/helper tested; PRD requires demo with failed request rollback. Manual proof: screenshot or video: <add link>. |
| SET-5 | Met | `server/src/modules/notifications/service.ts`, `server/src/modules/notifications/service.test.ts`, `server/src/modules/settings/quietHours.test.ts` | Notification job reads settings before sending; quiet-hours/mute tests checked. |
| OFF-1 | Partly | `app/src/features/offline/shiftsCache.ts`, `app/src/features/offline/shiftsCache.test.ts`, `app/src/features/schedule/useShiftsQuery.ts` (offline behavior referenced in docs/state) | Cache helper tests exist; PRD requires airplane-mode demo with visible "last updated" time. Manual proof: screenshot or video: <add link>. |
| STATE-1 | Met | `docs/STATE.md`, app TanStack Query usage under `app/src/features/**` | `docs/STATE.md` maps server data to TanStack Query and includes stale/gc times. |
| STATE-2 | Met | `docs/STATE.md`, `app/src/features/auth/session.ts`, `app/src/features/settings/settingsUiStore.ts` | Zustand used for app-only state; reason documented in `docs/STATE.md`. |
| STATE-3 | Met | `docs/STATE.md` | File exists and maps important data locations/stale/cache rules. |
| Sentry | Partly | `server/src/lib/sentry.ts`, `server/src/index.ts`, `server/src/lib/sentry.test.ts`, `docs/decisions/0007-error-tracking-sentry.md` | Server: Met (file). Mobile app: Not done. Sentry is integrated on the server. The mobile SDK includes native code and would have needed another development build, so it was not added before the deadline. |

## Not met / Partly summary

| ID | Status | Reason |
| --- | --- | --- |
| AUTH-2 | Partly | End-to-end Google sign-in on Android dev build not proven by saved artifact. |
| AUTH-6 | Partly | Invite deep-link end-to-end demo (correct team/role after sign-up) not saved as artifact. |
| FEED-1 | Partly | "Each event once" not captured as a dedicated saved proof artifact; tests and the load test do not show it. |
| FEED-4 | Partly | Infinite scroll/pull-to-refresh requires device/demo proof. |
| FEED-5 | Partly | Loading/empty/end/error and duplicate-request prevention need demo/saved proof. |
| SWAP-4 | Partly | Optimistic rollback demo with forced server failure not saved. |
| SWAP-5 | Partly | Feed row + push job end-to-end evidence not saved as artifact. |
| BILL-8 | Partly | Simulated failed renewal/grace/restriction run output not saved. |
| PUSH-4 | Partly | Notification tap deep-link demo not saved. |
| PUSH-5 | Partly | Muted notification type demo/evidence not saved. |
| SET-2 | Partly | Two-device/refetch demo artifact not saved (decision notes a manual check). |
| SET-4 | Partly | Optimistic settings rollback demo not saved. |
| OFF-1 | Partly | Airplane-mode demo with visible last-updated time not saved. |
| Sentry | Partly | Server integrated; mobile app SDK not added (native build needed). |

## Evidence gaps to fill manually

Still genuinely missing:

- Screenshots/videos for demo-only rows: AUTH-2, AUTH-6, FEED-4, FEED-5, SWAP-4, PUSH-4, PUSH-5, SET-2, SET-4, OFF-1.
- BILL-8: a saved `lifecycle-check` output showing the grace period and restricted access. No such file exists in `docs/perf`.
- SWAP-5: a saved end-to-end artifact showing the feed row and the queued push job.
- FEED-1: a saved artifact proving "each event once" (the load test checks HTTP 200 only).
- PUSH-5: a saved `push-check` output for the muted-type case.
- Sentry: the mobile app SDK is not added.
- A current saved `node scripts/verify.mjs` output is not committed (last saved: `docs/proofs/slice-8b-verify-output.txt`, 2026-11-27).

## Proof files checked

- `docs/perf/feed-explain.md` - exists, checked (2026-11-24).
- `docs/perf/billing-pipeline-proof-2026-11-27.txt` - exists, checked (run 2026-11-27, before Phase 6).
- `docs/perf/db-row-counts-2026-12-04.txt` - exists, checked (Neon SQL Editor counts, 2026-12-04).
- `docs/perf/server-tests-2026-12-04.txt` - exists, checked (44 files, 343 tests passed).
- `docs/perf/app-tests-2026-12-04.txt` - exists, checked (29 files, 150 tests passed).
- `docs/perf/README.md` - index, updated in this task.
- `docs/proofs/slice-8b-verify-output.txt` - exists, checked (2026-11-27).
- `docs/perf/shard-proof-2026-12-05.txt` - exists, checked (run 2026-12-05; all 7 steps PASS, `shard_check_result: PASS`).
- `load-tests/README.md`, `load-tests/REPORT.template.md`, and `load-tests/results/*.json` - exist, checked.
