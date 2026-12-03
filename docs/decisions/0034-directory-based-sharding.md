# 0034: Directory-based sharding

Status: Accepted
Date: 2026-12-02
Source: Phase 6, sharding simulation

## Problem

Hashing `team_id` alone routes evenly across N shards, but makes it impossible to move a single hot team to a dedicated shard without re-hashing every team.

## Decision

Store team-to-shard assignments in a global `team_shards (team_id uuid pk, shard smallint)` directory table.
- New teams are assigned `shard = fnv1a32(teamId) mod SHARD_COUNT` (`2` when `SHARD_B_URL` is set, `1` otherwise).
- `getShardFor(teamId)` resolves via `team_shards`, cached in an in-process `Map` (5-minute TTL) and Redis (1-hour TTL); missing rows default to `shard 0`.
- Cross-shard jobs use `forEachShard(callback)` to visit every configured shard.

## Why

- Gives even initial distribution via `fnv1a32` while allowing a hot team to be migrated to its own shard later by copying its rows and updating one directory row.
- Two-level caching keeps directory lookups off the database hot path.
