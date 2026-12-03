# Rota Architecture

## Settings sync (SET-1, SET-3, SET-4, SET-5)

`settings` is a global table keyed by `user_id`. The server is the single source of truth. The app reads settings on open and foreground return; there is no real-time settings channel.

Each changed field also has a server-set timestamp in `field_updated_at`. The server sets `updated_at`. The latest server write wins.

Known weakness: an offline device can hold an older local change. If it sends that change after a newer one from another device, the older value can overwrite the newer one. Device clocks are not trusted; only server timestamps count. This is the documented trade-off required by SET-3.

## Push notification pipeline (PUSH-1 to PUSH-6)

1. A shift, swap, or billing write happens inside a shard transaction.
2. The service records an activity event and keeps its returned event ID in a `NotificationCollector`.
3. After the transaction commits, the collector asks the BullMQ queue to enqueue `notify-<eventId>`. BullMQ custom IDs cannot contain `:`. A queue failure is logged and does not fail the original request.
4. The `push-notifications` worker loads the event and recipients. Recipients come from the activity payload and team membership roles; the actor is excluded.
5. The worker loads each recipient's settings. Muted notification groups send nothing. Non-urgent events during quiet hours are delayed until quiet hours end. `billing_access_restricted` is urgent and is not delayed.
6. The Expo adapter sends Android push messages in batches of 100. Only `providers/push/expo.ts` knows the Expo response shape.
7. `notification_log` stores one processed `(event_id, user_id)` pair, so retries and duplicate events do not send the same notification twice. This table is global because the event ID is only an opaque UUID from a shard table.
8. A `receipts` job checks Expo receipts after 15 minutes. Receipt IDs are sent in batches of 1000. If Expo reports `DeviceNotRegistered`, the device row is deleted.
9. Tokens are never logged and never included in error messages. Requests are rate-limited with Redis.

## Mobile app push, settings, and offline (PUSH-1, PUSH-4, SET-2, SET-4, OFF-1)

- The app uses the Android development build, not Expo Go. `app/app.config.js` supplies `android.googleServicesFile` from the EAS `GOOGLE_SERVICES_JSON` file variable, with a local ignored fallback. The `expo-notifications` plugin sets `defaultChannel`.
- On bootstrap, sign-in, or sign-up, the app creates the `default` Android channel, asks permission if needed, gets an Expo push token with the EAS project id, and registers the device. The push token and returned device id live in SecureStore. Logout removes the server device and local copies.
- Foreground notifications are shown by the app handler. Taps and cold-start responses map `rota://team/<teamId>/schedule|swaps|members` and `rota://billing` to app routes; unknown links are ignored.
- Settings are server-owned under `/me/settings`. The app reads them with TanStack Query, refetches on screen focus and app foreground, and patches optimistically with rollback on failure. The selected theme mirrors the server value in Zustand for immediate app-wide rendering.
- The Schedule screen saves the latest fetched week to AsyncStorage only in `features/offline`. If the live request fails, it shows that saved copy with an “Offline view” label and the saved time; cached data is never presented as live. Tokens and credentials never go to AsyncStorage.

## Database pools and read/write routing

- Each database role maintains a primary pool (`DATABASE_URL` / `SHARD_B_URL`) for writes and transactions, and a read pool (`DATABASE_READ_URL`, defaulting to the primary pool when unset) for eventual-consistency reads.
- Pool sizes are bounded by `DB_POOL_MAX` (default `10`) per pool so PgBouncer / Neon connection limits are respected across instances.
- Repository read functions accept an optional `{ consistency: "eventual" | "strong" }` option.
- **Read-your-own-writes:** After a successful non-GET request (`status < 400`) by an authenticated user, the server sets `ryow:<userId>` in Redis with a 5-second TTL. Subsequent reads by that user within 5 seconds route to the primary pool; reads after the window use the read pool. If Redis is unavailable, reads safely fall back to the primary pool.

## Caching (Redis cache-aside)

Implemented in `server/src/lib/cache.ts` with `v1:` key prefixes, explicit TTLs, and post-commit invalidation:
- **Cached:**
  - Team roster (`v1:roster:<teamId>`, TTL 60s) — invalidated after membership add, role change, or removal.
  - Shift calendar (`v1:shifts:<teamId>:v<version>:<from>:<to>:<assignee>`, TTL 30s) — invalidated via per-team version bump after shift create, update, delete, or swap approval.
  - Activity feed first page only (`v1:feed:<teamId>:limit:20` and `:50`, TTL 15s) — invalidated after commit by `NotificationCollector.flush()`. Cursor-paginated pages are **never** cached.
- **Never cached:** `subscriptions`, `payment_status`, `credit_balances`, `idempotency_keys`, `webhook_events`, `tokens`, and `settings` (enforced by `assertCacheableDomain`).
- **Failure mode and toggle:** Cache operations fail **open** (log a warning without cached values and fall through to the database). Setting `CACHE_ENABLED=false` bypasses all cache reads and writes.

## Sharding

Operational team tables are split across two PostgreSQL databases (`shard 0` and `shard 1` when `SHARD_B_URL` is set) using `team_id` and the `team_shards` directory table. See [`docs/SHARDING.md`](SHARDING.md) for details.
