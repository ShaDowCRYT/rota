# 0035: Read-your-own-writes via Redis TTL key

Status: Accepted
Date: 2026-12-02
Source: Phase 6, read/write routing

## Problem

When reads go to a read replica (`DATABASE_READ_URL`), a user who just performed a write might not see their own change if replication lags briefly.

## Decision

After any successful non-GET request (`status < 400`) by an authenticated user, set Redis key `ryow:<userId>` with a 5-second TTL.
- Subsequent reads by that user within 5 seconds route to the primary pool via `AsyncLocalStorage` (`runWithReadRouting`).
- Reads outside the window route to the read pool unless a repository caller passes `{ consistency: "strong" }`.
- If Redis is unavailable, `isRecentWrite` returns `true` so reads safely fall back to the primary pool.

## Why

- Protects user-facing read-after-write consistency without forcing all global read traffic onto the primary database.
- Failing safe to primary guarantees correctness during Redis outages.
