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
| RBAC-2 | Met | `server/src/modules/teams/permissions.test.ts`, `server/src/db/shard.ts`, `server/src/db/shardDirectory.ts`, `server/scripts/shard-check.ts` | Permissions/shard tests exist; real two-shard proof script: `server/scripts/shard-check.ts` (output not saved in `docs/perf` in this task). |
| RBAC-3 | Met | `server/src/modules/teams/permissions.test.ts`, app role-aware UI in `app/src/features/**` | Server-side tests run without app; UI hiding is not relied on. Manual UI check: screenshot or video: <add link>. |
| CAL-1 | Partly | `server/src/modules/shifts/routes.ts`, `server/src/modules/shifts/service.ts`, `server/src/modules/shifts/repository.ts`, app schedule screens under `app/src/app/team/[teamId]/` and `app/src/features/shifts/` | API/code exists; PRD check requires row in shifts table after create shown as evidence. Manual/DB proof: screenshot or video: <add link>. |
| FEED-1 | Partly | `server/src/modules/activity/service.ts`, `server/src/modules/activity/repository.ts`, `server/src/modules/activity/feed.test.ts` | Feed tests exist; "shows each event once" not separately captured as saved proof artifact in this task. |
| FEED-2 | Met | `server/src/modules/activity/repository.ts`, `server/src/modules/activity/feed.test.ts`, `server/src/modules/activity/schema.ts` | `server/src/modules/activity/feed.test.ts` covers keyset/cursor behavior; `docs/perf/feed-explain.md` shows cursor query. |
| FEED-3 | Met | `server/drizzle/shard/0002_brief_slayback.sql` (index migration, referenced by perf doc), `docs/perf/feed-explain.md` | `docs/perf/feed-explain.md` (2026-11-24) contains EXPLAIN ANALYZE before/after and same ordering proof. |
| FEED-4 | Partly | `app/src/app/team/[teamId]/activity.tsx` (FlashList usage expected by project state), `app/package.json` | Code/dependency present; PRD requires demo. Manual proof: screenshot or video: <add link>. |
| FEED-5 | Partly | `app/src/features/activity/feedMerge.test.ts`, `app/src/features/activity/activityApi.test.ts`, activity screen implementation | Some helper tests exist; PRD requires demo and explicit duplicate-request-on-fast-scroll proof. Manual proof: screenshot or video: <add link>. |
| FEED-6 | Partly | `server/scripts/seed-activity.ts`, `docs/perf/feed-explain.md` | `docs/perf/feed-explain.md` records 10,000 seeded rows for one proof run; fresh count query output not saved in `docs/perf` during this task. |
| SWAP-1 | Met | `server/src/modules/swaps/service.ts`, `server/src/modules/swaps/routes.ts`, `server/src/modules/swaps/rules.test.ts` | `server/src/modules/swaps/rules.test.ts` covers pending swap request creation. |
| SWAP-2 | Met | `server/src/modules/swaps/service.ts`, `server/src/modules/swaps/rules.test.ts` | Rules/service tests cover approve/reject and assignee change behavior; transaction in service. |
| SWAP-3 | Met | `server/src/modules/swaps/service.ts`, `server/src/modules/swaps/rules.test.ts` | Conflict/invalid swap cases covered by tests. |
| SWAP-4 | Partly | `app/src/features/swaps/optimistic.ts`, `app/src/features/swaps/optimistic.test.ts` | Optimistic cache/rollback unit behavior tested; PRD requires demo with server forced to fail. Manual proof: screenshot or video: <add link>. |
| SWAP-5 | Partly | `server/src/modules/swaps/service.ts`, `server/src/modules/notifications/enqueue.ts`, `server/src/modules/notifications/service.ts`, `server/src/modules/notifications/service.test.ts` | Feed event + notification job code/tests exist; end-to-end demo/artifact not saved here. |
| BILL-1 | Met | `server/src/db/schema/global.ts` (plans seed/migration area), `server/src/modules/billing/service.ts`, `server/src/modules/billing/proration.ts`, `server/src/modules/billing/proration.test.ts` | Plan cents/seat rules covered by code/tests; seed exists in migrations/schema setup. |
| BILL-2 | Met | `server/src/modules/billing/proration.ts`, `server/src/modules/billing/proration.test.ts` | `server/src/modules/billing/proration.test.ts` has 20 `it(...)` cases including required PRD examples/invariants. |
| BILL-3 | Partly | `server/src/modules/billing/routes.ts`, `server/src/modules/billing/webhook.ts`, `server/src/modules/billing/worker.ts`, `server/src/modules/billing/webhook.test.ts`, `server/scripts/billing-pipeline-check.ts` | Code/tests/scripts exist; PRD requires paid only after webhook processing shown in real flow. Proof script output not saved in `docs/perf`; manual/saved run: screenshot or video: <add link>. |
| BILL-4 | Met | `server/src/modules/billing/webhook.ts`, `server/src/modules/billing/worker.ts`, `server/src/modules/billing/webhook.test.ts`, `server/src/modules/billing/worker.test.ts` | Webhook signature/dedupe/job tests checked. Real duplicate-delivery script: `server/scripts/billing-pipeline-check.ts` (output not saved here). |
| BILL-5 | Met | `server/src/modules/billing/idempotency.ts`, `server/src/modules/billing/idempotency.test.ts`, `server/src/modules/billing/idempotency.behavior.test.ts` | Idempotency behavior tests checked. |
| BILL-6 | Partly | `server/src/modules/billing/paymentApply.ts`, `server/src/modules/billing/repository.ts`, `server/scripts/rebuild-subscription.ts`, `server/scripts/billing-pipeline-check.ts`, `docs/BILLING.md` | Append-only ledger/rebuild code exists; BILL-6 requires rebuild script matches live state evidence. Saved proof not present in `docs/perf`; run output: screenshot or video: <add link>. |
| BILL-7 | Met | `server/src/modules/billing/service.ts`, `server/src/modules/teams/seats.ts`, `server/src/modules/billing/service.test.ts`, `server/src/modules/teams/invites.test.ts`/seat-related tests | Server seat-limit enforcement in code/tests; Starter/seat-cap checks present in billing/proration and service tests. |
| BILL-8 | Partly | `server/src/modules/billing/lifecycle.ts`, `server/src/modules/billing/maintenance.ts`, `server/src/modules/billing/lifecycle.test.ts`, `server/src/modules/billing/maintenance.test.ts`, `server/scripts/lifecycle-check.ts` | Tests and lifecycle-check script exist; PRD requires simulated failed renewal evidence. Saved output not in `docs/perf`; screenshot or video: <add link>. |
| PUSH-1 | Partly | `server/src/modules/devices/routes.ts`, `server/src/modules/devices/service.ts`, `server/src/db/schema/global.ts` (devices table), `app/src/features/push/pushRegistration.ts`, `app/src/features/push/pushRegistration.test.ts` | Code/tests exist; PRD check asks for rows in devices table. DB proof/screenshot: screenshot or video: <add link>. |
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

## Not met / Partly summary

| ID | Status | Reason |
| --- | --- | --- |
| AUTH-2 | Partly | End-to-end Google sign-in on Android dev build not proven by saved artifact in this task. |
| AUTH-6 | Partly | Invite deep-link end-to-end demo (correct team/role after sign-up) not saved as artifact. |
| CAL-1 | Partly | Create-shift DB row evidence/demo not saved in this task. |
| FEED-1 | Partly | "Each event once" not captured as a dedicated saved proof artifact beyond tests/code. |
| FEED-4 | Partly | Infinite scroll/pull-to-refresh requires device/demo proof. |
| FEED-5 | Partly | Loading/empty/end/error and duplicate-request prevention need demo/saved proof. |
| FEED-6 | Partly | 10,000-row seed proof exists historically in EXPLAIN doc, but fresh count output not saved in `docs/perf` during this task. |
| SWAP-4 | Partly | Optimistic rollback demo with forced server failure not saved. |
| SWAP-5 | Partly | Feed row + push job end-to-end evidence not saved as artifact. |
| BILL-3 | Partly | Real test-mode checkout/webhook paid-after-verification proof output not saved. |
| BILL-6 | Partly | Rebuild-from-ledger script match output not saved in `docs/perf`. |
| BILL-8 | Partly | Simulated failed renewal/grace/restriction run output not saved. |
| PUSH-1 | Partly | Device row DB evidence not saved. |
| PUSH-4 | Partly | Notification tap deep-link demo not saved. |
| PUSH-5 | Partly | Muted notification type demo/evidence not saved. |
| SET-2 | Partly | Two-device/refetch demo artifact not saved (decision notes a manual check). |
| SET-4 | Partly | Optimistic settings rollback demo not saved. |
| OFF-1 | Partly | Airplane-mode demo with visible last-updated time not saved. |

## Evidence gaps to fill manually

- Save script outputs for `billing-pipeline-check`, `lifecycle-check`, `push-check`, `shard-check`, and rebuild-subscription into `docs/perf/` with date and command.
- Save k6 before/after results and fill `load-tests/REPORT.template.md` (or a final report file) with measured numbers.
- Add screenshots/videos for demo-only PRD checks marked Partly.
- If you run `node scripts/verify.mjs` for this slice, save its output under `docs/proofs/` or `docs/perf/` and update this file.

## Proof files checked

- `docs/perf/feed-explain.md` - exists, checked.
- `docs/perf/README.md` - created in this task.
- `docs/proofs/slice-8b-verify-output.txt` - exists, checked.
