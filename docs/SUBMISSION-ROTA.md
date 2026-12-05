# Rota submission

This section is ready to paste into the final repo's `SUBMISSION.md`.

## Rota links

| Item | Link |
| --- | --- |
| GitHub repository | `https://github.com/ShaDowCRYT/rota` |
| Android build (preview) | `https://expo.dev/accounts/shadoweeee/projects/rota/builds/cdd62653-be9b-44c2-b194-7169067125d7` |
| Live backend | `https://rota-api-nmg8.onrender.com` |
| Demo video | `<add link>` |
| LinkedIn post | `<add link>` |

## Docs

| Doc | Description |
| --- | --- |
| [`README.md`](../README.md) | Project overview, setup, env vars, billing/deploy notes, and demo placeholders. |
| [`docs/Rota-PRD.md`](Rota-PRD.md) | Product requirements and requirement IDs. |
| [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) | System design, data flow, caching, sharding, queues, and diagrams. |
| [`docs/STATE.md`](STATE.md) | Where app data lives and why (TanStack Query, Zustand, SecureStore, AsyncStorage). |
| [`docs/SECURITY.md`](SECURITY.md) | Eight PRD threats, mitigations, proof locations, and known limits. |
| [`docs/SHARDING.md`](SHARDING.md) | Shard key, directory routing, hot-team handling, and harder queries. |
| [`docs/BILLING.md`](BILLING.md) | Plans, proration, webhook pipeline, lifecycle, reconciliation, and proof scripts. |
| [`docs/EVIDENCE.md`](EVIDENCE.md) | Requirement-by-requirement evidence table and honesty notes. |
| [`docs/perf/README.md`](perf/README.md) | Saved proof files, dates, and commands. |
| [`docs/LEARNING-LOG.md`](LEARNING-LOG.md) | Developer learning log (written by developer). |
| [`docs/decisions/`](decisions/) | Architecture/implementation decision records. |

## Tests

- Server tests: `cd server && npm test` (Vitest)
- App tests: `cd app && npm test` (Vitest)
- Full verification: `node scripts/verify.mjs` (from repo root)

## Load test

- Scripts: [`load-tests/feed-200vu.js`](../load-tests/feed-200vu.js), [`load-tests/run.ps1`](../load-tests/run.ps1)
- Report template: [`load-tests/REPORT.template.md`](../load-tests/REPORT.template.md)
- Saved proof index: [`docs/perf/README.md`](perf/README.md)

## Interview question map (PRD section 13)

| Question | Where the answer lives |
| --- | --- |
| Why cursor pagination instead of offset? | `docs/Rota-PRD.md` FEED-2/FEED-3; `server/src/modules/activity/feed.test.ts`; `server/src/modules/activity/repository.ts`; `docs/perf/feed-explain.md`; `docs/ARCHITECTURE.md` (feed/caching notes). |
| Staff calls delete-shift with Postman. What stops them? | `docs/Rota-PRD.md` RBAC-1; `server/src/middleware/teamRole.ts`; `server/src/modules/shifts/routes.ts`; `server/src/modules/teams/permissions.test.ts`; `docs/SECURITY.md` threat 3. |
| Access token is stolen. What can the attacker do and for how long? | `docs/Rota-PRD.md` AUTH-3/AUTH-4; `docs/SECURITY.md` threat 1 and known limits; `server/src/middleware/auth.ts`; `server/src/lib/tokens.ts`; `docs/decisions/0012-password-hashing-and-access-tokens.md`. |
| Team customer adds 3 seats with 12 days left in a 30-day period. Charge? | `docs/Rota-PRD.md` section 4.2 (360 cents); `server/src/modules/billing/proration.ts`; `server/src/modules/billing/proration.test.ts`; `docs/BILLING.md`. |
| Provider sends the same webhook three times. What happens? | `docs/Rota-PRD.md` BILL-4; `server/src/modules/billing/webhook.ts`; `server/src/modules/billing/worker.ts`; `server/src/modules/billing/webhook.test.ts`; `docs/BILLING.md`; `docs/SECURITY.md` threat 7/8. |
| Quiet hours changed offline on phone, then on tablet. Which wins? | `docs/Rota-PRD.md` SET-3; `docs/ARCHITECTURE.md` settings sync weakness; `server/src/modules/settings/service.ts`; `server/src/modules/settings/quietHours.test.ts`; `docs/SECURITY.md` does not cover this product conflict, see ARCHITECTURE. |
| Why `team_id` as shard key? When does it fail? | `docs/SHARDING.md`; `docs/decisions/0034-directory-based-sharding.md`; `server/src/db/shard.ts`; `server/src/db/shardDirectory.ts`. |
| Why send push from a job instead of the request? | `docs/Rota-PRD.md` PUSH-2; `server/src/modules/notifications/enqueue.ts`; `server/src/modules/notifications/service.ts`; `server/src/jobs/pushQueue.ts`; `docs/ARCHITECTURE.md` push pipeline. |
