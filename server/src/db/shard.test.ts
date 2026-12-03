import { randomUUID } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import type { Database } from "./client.js";
import { runWithReadRouting } from "./readRouting.js";
import {
  configureShards,
  fnv1a32,
  forEachShard,
  getShardFor,
  getShardForRead,
  shardIndexFor,
} from "./shard.js";
import { createShardDirectory } from "./shardDirectory.js";

const teamIds = Array.from({ length: 64 }, (_, index) => `team-${index}`);

function fakeDatabase(): Database {
  return {} as Database;
}

describe("shard router", () => {
  it("shardIndexFor is stable and uses fnv1a32", () => {
    const first = shardIndexFor("team-1", 3);
    const second = shardIndexFor("team-1", 3);

    expect(first).toBe(second);
    expect(first).toBe(fnv1a32("team-1") % 3);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(3);
  });

  it("routes each team to the matching static database", async () => {
    const databases = [fakeDatabase(), fakeDatabase(), fakeDatabase()];
    configureShards(databases);

    for (const teamId of teamIds) {
      const index = shardIndexFor(teamId, databases.length);
      const expected = databases[index];
      expect(expected).toBeDefined();
      await expect(getShardFor(teamId)).resolves.toBe(expected);
    }
  });

  it("rejects an empty database list", () => {
    expect(() => configureShards([])).toThrow(
      "at least one shard database is required",
    );
  });

  it("uses the read database only when the request is not forced to primary", async () => {
    const readDatabase = fakeDatabase();
    const writeDatabase = fakeDatabase();
    configureShards({
      shardCount: 1,
      getDatabase: (_shard, mode) =>
        mode === "read" ? readDatabase : writeDatabase,
      directory: {
        resolve: async () => 0,
        invalidate: async () => {},
      },
    });

    await runWithReadRouting(false, async () => {
      await expect(getShardForRead("team-1")).resolves.toBe(readDatabase);
    });
    await runWithReadRouting(true, async () => {
      await expect(getShardForRead("team-1")).resolves.toBe(writeDatabase);
    });
    await expect(getShardFor("team-1")).resolves.toBe(writeDatabase);
  });

  it("distributes 1,000 random UUIDs roughly evenly across 2 shards (40%-60%)", () => {
    const counts = [0, 0];
    for (let i = 0; i < 1000; i += 1) {
      const shard = shardIndexFor(randomUUID(), 2);
      counts[shard] = (counts[shard] ?? 0) + 1;
    }

    expect(counts[0]).toBeGreaterThanOrEqual(400);
    expect(counts[0]).toBeLessThanOrEqual(600);
    expect(counts[1]).toBeGreaterThanOrEqual(400);
    expect(counts[1]).toBeLessThanOrEqual(600);
  });

  it("routes every team to shard 0 in single-shard mode", async () => {
    const primaryDb = fakeDatabase();
    configureShards({
      shardCount: 1,
      getDatabase: () => primaryDb,
    });

    for (let i = 0; i < 20; i += 1) {
      const teamId = randomUUID();
      expect(shardIndexFor(teamId, 1)).toBe(0);
      await expect(getShardFor(teamId)).resolves.toBe(primaryDb);
    }
  });

  it("forEachShard visits every configured shard", async () => {
    const shard0 = fakeDatabase();
    const shard1 = fakeDatabase();
    configureShards({
      shardCount: 2,
      getDatabase: (shard) => (shard === 0 ? shard0 : shard1),
    });

    const visited: Array<{ shard: number; db: Database }> = [];
    await forEachShard(async (db, shard) => {
      visited.push({ shard, db });
    });

    expect(visited).toEqual([
      { shard: 0, db: shard0 },
      { shard: 1, db: shard1 },
    ]);
  });

  it("caches shard directory lookups in memory and Redis and defaults missing rows to shard 0", async () => {
    let nowMs = 1_000_000;
    const redisStore = new Map<string, string>();
    const dbResults: Array<Array<{ shard: number }>> = [[{ shard: 1 }], []];
    const dbSelect = vi.fn(async () => dbResults.shift() ?? []);

    const directory = createShardDirectory({
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () => dbSelect(),
            }),
          }),
        }),
      } as unknown as Database,
      shardCount: 2,
      now: () => nowMs,
      cache: {
        get: async (key) => redisStore.get(key) ?? null,
        set: async (key, value) => {
          redisStore.set(key, value);
          return "OK";
        },
        del: async (key) => {
          redisStore.delete(key);
          return 1;
        },
      },
    });

    await expect(directory.resolve("team-b")).resolves.toBe(1);
    expect(dbSelect).toHaveBeenCalledTimes(1);

    // Second call hits in-process Map cache
    await expect(directory.resolve("team-b")).resolves.toBe(1);
    expect(dbSelect).toHaveBeenCalledTimes(1);

    // Advance past 5m in-process TTL -> hits Redis cache, not DB
    nowMs += 5 * 60 * 1000 + 1;
    await expect(directory.resolve("team-b")).resolves.toBe(1);
    expect(dbSelect).toHaveBeenCalledTimes(1);

    // Missing row defaults to shard 0
    await expect(directory.resolve("team-missing")).resolves.toBe(0);
  });
});
