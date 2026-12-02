# 0036: Redis cache-aside and invalidation rules

Status: Accepted
Date: 2026-12-02
Source: Phase 6, caching

## Problem

Repeated reads of team rosters, weekly shift calendars, and the first page of the activity feed add unnecessary database load.

## Decision

Implement Redis cache-aside in `server/src/lib/cache.ts` with `v1:` key prefixes, explicit TTLs, and post-commit invalidation:
- Team roster: 60s TTL; invalidated after membership add, role change, or removal.
- Shift calendar (per team, range, assignee): 30s TTL keyed by a per-team version counter; invalidated after shift create, update, delete, or swap approval.
- Activity feed first page (`limit` 20 or 50 only): 15s TTL; invalidated after transaction commit in `NotificationCollector.flush()`. Cursor pages are never cached.
- Forbidden domains (`subscriptions`, `payment_status`, `credit_balances`, `idempotency_keys`, `webhook_events`, `tokens`, `settings`) are never cached and are rejected by `assertCacheableDomain`.
- `CACHE_ENABLED=false` disables all cache reads and writes for before/after load testing.

## Why

- Short TTLs plus post-commit invalidation keep reads fast while preventing stale data after writes and avoiding premature invalidation on rolled-back transactions.
- Money, auth, and server-owned settings stay strictly on the database.
