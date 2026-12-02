# 0033: Pool sizing for primary, read, and shard pools

Status: Accepted
Date: 2026-12-02
Source: Phase 6, backend system design standard (updates reasoning in 0003)

## Problem

Phase 6 introduces a dedicated read pool (`DATABASE_READ_URL`) and an optional second shard pool (`SHARD_B_URL`). Each pool opens its own connections from the Node.js process, so we need to update the reasoning from decision `0003` for multiple pools.

## Decision

Keep `DB_POOL_MAX` (default `10`, range `1–20`) as the maximum per pool:
- Primary pool (shard 0 writes & transactions): `max = DB_POOL_MAX` (10)
- Read pool (`DATABASE_READ_URL`, created only when distinct from primary): `max = DB_POOL_MAX` (10)
- Shard B pool (`SHARD_B_URL`, created lazily only when configured): `max = DB_POOL_MAX` (10)

## Why

- Neon's pooled endpoints already multiplex clients through PgBouncer, so each application pool only needs a small cap (10) to avoid exhausting compute or connection limits.
- When `DATABASE_READ_URL` or `SHARD_B_URL` is unset, no extra pool is created (the read pool aliases the primary pool, and Shard B is not allocated).
- Worst-case connections per server instance across all three pools is 30, well within Neon's PgBouncer limits while keeping idle memory low (`idleTimeoutMillis: 30_000`).
