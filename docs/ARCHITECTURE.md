# Rota Architecture

## Overview

Rota is an Expo React Native app talking to a Node.js/Express API. The API uses PostgreSQL (global + team-sharded databases), Redis for cache/rate limits/locks/read-your-own-writes, and BullMQ for background jobs. Payments use Flutterwave test mode through a server-side adapter. Push notifications are sent through an Expo push adapter from background jobs.

## System diagram

```mermaid
flowchart LR
  App[Expo Android app] -->|HTTPS API| API[Express API]
  API -->|SQL read/write| PG0[(Global PostgreSQL / Shard 0)]
  API -->|SQL team data by team_id| PG1[(Shard 1 PostgreSQL)]
  API -->|cache, rate limits, locks, RYOW, BullMQ| Redis[(Redis)]
  API -->|enqueue jobs| Queue[BullMQ queues]
  Worker[BullMQ worker in API process when RUN_WORKER=true] -->|consume jobs| Queue
  Worker -->|send push| Expo[Expo Push Service]
  Worker -->|verify tx / create checkout| Flutterwave[Flutterwave test mode]
  Flutterwave -->|webhook verif-hash| API
  API -->|store event, enqueue| Queue
  App -->|open checkout URL| Flutterwave
```

## Main flows

### Login

1. App sends credentials to `POST /auth/login` or Google ID token to `POST /auth/google`.
2. API validates input with Zod, checks Redis rate limits, verifies password/Google token, and loads user from global DB.
3. API issues a short-lived access JWT and a rotated opaque refresh token hash stored in global DB.
4. App stores access token in memory/session state and refresh token in expo-secure-store.

### Shift change causing a push

1. Owner/manager creates/updates/deletes a shift via API.
2. Route validates Zod + role + writable team; service writes shift on the team's shard inside a transaction and records an activity event.
3. After commit, `NotificationCollector.flush()` enqueues a BullMQ notify job (and invalidates feed cache).
4. Worker loads event, resolves recipients, checks settings/quiet hours/type toggles, sends Expo push, logs notification dedupe, and schedules receipt checks.
5. Invalid Expo device tokens are deleted.

### Payment and webhook

```mermaid
sequenceDiagram
  participant App
  participant API
  participant FW as Flutterwave
  participant DB as PostgreSQL
  participant Q as BullMQ
  participant W as Worker

  App->>API: POST /teams/:teamId/billing/checkout (Idempotency-Key)
  API->>DB: store payment + idempotency record
  API->>FW: create hosted checkout (test mode)
  API-->>App: checkoutUrl (app does not mark paid)
  App->>FW: user pays in test mode
  FW-->>API: POST /webhooks/flutterwave (verif-hash)
  API->>API: verify hash, parse/store event, dedupe
  API->>Q: enqueue webhook job
  API-->>FW: 200 queued/duplicate/ignored
  W->>Q: consume webhook job
  W->>FW: verify transaction by id/reference
  W->>DB: compare tx_ref/amount/currency; append ledger; update payment/subscription
  App->>API: GET /teams/:teamId/billing
  API-->>App: server state from DB (never cached)
```

## Pooling

- PostgreSQL connections use `pg` pools through Drizzle. Pool size is controlled by `DB_POOL_MAX` (default 10) per pool.
- Primary pools handle writes/transactions. A read pool uses `DATABASE_READ_URL` when configured; otherwise it aliases the primary.
- Optional Shard B uses `SHARD_B_URL`/`SHARD_B_URL_DIRECT` with its own pool when configured.
- Decision: `docs/decisions/0033-pool-sizing-for-read-and-shard-pools.md`.

## Read/write routing

- Repository read methods accept `{ consistency: "eventual" | "strong" }`.
- Normal reads can use the read pool. Writes and strong reads use primary.
- **Read-your-own-writes:** after a successful non-GET authenticated request (`status < 400`), the server sets `ryow:<userId>` in Redis with a 5-second TTL. Reads within that window route to primary; after it, reads can use the read pool.
- If Redis is unavailable for RYOW checks, reads fail safe to primary.
- Decisions: `docs/decisions/0035-read-your-own-writes-redis-ttl.md`.

## Caching

Redis cache-aside is implemented in `server/src/lib/cache.ts` with `v1:` key prefixes.

**Cached:**
- Team roster: `v1:roster:<teamId>`, TTL 60s. Invalidated after membership add, role change, or removal.
- Shift calendar: `v1:shifts:<teamId>:v<version>:<from>:<to>:<assignee>`, TTL 30s. Invalidated by per-team version bump after shift create/update/delete or swap approval.
- Activity feed first page only: `v1:feed:<teamId>:limit:20` and `:50`, TTL 15s. Invalidated after commit by `NotificationCollector.flush()`.

**Not cached (never):**
- `subscriptions`, `payment_status`, `credit_balances`, `idempotency_keys`, `webhook_events`, `tokens`, `settings`.
- Cursor-paginated activity feed pages beyond the first page are never cached.
- `assertCacheableDomain` rejects forbidden domains.

**Behavior:** cache operations fail open (log warning, fall back to DB). `CACHE_ENABLED=false` disables cache reads/writes for before/after load tests. Rate limits remain fail closed.
- Decisions: `docs/decisions/0036-redis-cache-aside-and-invalidation.md`, `docs/decisions/0037-fail-open-cache-vs-fail-closed-rate-limits.md`.

## Rate limits

- The activity feed allows 60 requests per 900s per user, keyed by `rl:activity:user:<userId>`.
- The activity feed route verifies the access token, checks the rate limit, then loads the user and membership. A rejected `429` performs no database queries.
- Login allows 10 requests per 900s per IP and 5 per 900s per email. When a trusted proxy sends `X-Forwarded-For`, set `TRUST_PROXY_HOPS` to the number of proxies in front of the server.
- Load test details: `load-tests/REPORT.template.md`.

## Sharding

- Team-scoped operational data is sharded by `team_id` across shard 0 and optional shard 1 when `SHARD_B_URL` is set.
- Global DB holds users, refresh tokens, devices, settings, plans, invites, idempotency keys, notification log, `user_teams`, and `team_shards`.
- `team_shards` is a directory table in the global DB. Lookups are cached in-process (5 min) and Redis (1 hour); missing rows default to shard 0.
- New teams are assigned by `fnv1a32(teamId) mod SHARD_COUNT`.
- Cross-shard operations use `forEachShard`.
- No shard-group table has a foreign key to a global-group table.
- Details: `docs/SHARDING.md`, decision `docs/decisions/0034-directory-based-sharding.md`.

## Queues and jobs

- BullMQ on Redis handles slow/unreliable work: push notifications, billing webhooks, billing maintenance/reconciliation, and receipt checks.
- Jobs use retries with exponential backoff and retain failed jobs for inspection.
- Webhook route verifies signature, stores event, enqueues job, and returns quickly; the worker does verification and DB writes.
- Notification jobs are enqueued after DB commit. Push sending respects quiet hours and notification type toggles. Invalid Expo tokens are deleted.
- Billing maintenance runs on a 15-minute scheduler and startup catch-up; stale pending renewals are reconciled through the same verified payment apply path.
- Decisions: `docs/decisions/0029-billing-webhook-failure-and-proof-data.md`, `docs/decisions/0030-billing-lifecycle-and-reconciliation.md`, `docs/decisions/0031-push-job-id-format.md`.

## Settings conflict handling and weakness

- `settings` is global, keyed by `user_id`. Server is the source of truth.
- Each changed field has a server-set timestamp in `field_updated_at`; server sets `updated_at`. Latest server write wins.
- App refetches settings on open/focus/foreground; there is no real-time settings channel.
- **Known weakness:** an offline device can hold an older local change and send it after a newer change from another device, overwriting newer data. Device clocks are not trusted; only server timestamps count. This is the documented SET-3 trade-off.

## Payment flow

- Owner starts checkout with idempotency key; server creates Flutterwave test checkout and returns URL/reference.
- App opens checkout URL but never decides payment success. Billing return page only tells user payment is processing.
- Flutterwave webhook hits server: verify `verif-hash`, store event, dedupe by event key, enqueue job, return fast.
- Worker verifies transaction with Flutterwave API, checks `tx_ref`, integer cents, and currency. Mismatch/invalid state does not mark paid.
- Ledger entries are append-only; subscription state is rebuildable from ledger. Duplicate/replayed events do not double-apply.
- Details: `docs/BILLING.md`.

## Observability and safety

- Request logging includes request id, user id where available, route, response time, and result.
- Sentry is configured on server and app dependencies exist; app runtime wiring may be partial depending on build phase.
- No secrets in repo/app. `.env.example` has names only. `scripts/verify.mjs` checks for tracked env files/secret patterns.
