# 0037: Fail-open cache vs fail-closed rate limits

Status: Accepted
Date: 2026-12-02
Source: Phase 6, caching

## Problem

Both caching and rate limiting depend on Redis, but they have opposite failure semantics when Redis is unavailable.

## Decision

- **Cache (`server/src/lib/cache.ts`):** Fail **open**. Catch Redis or JSON parse errors, log a warning without cached values, and fall through to PostgreSQL.
- **Rate limits (decision `0013`):** Remain fail **closed** (return `503` when Redis is unavailable).

## Why

- Cache is an optimization: falling through to PostgreSQL preserves availability and correctness.
- Rate limiting is a security control against brute-force and abuse: failing open would disable protection during an outage.
