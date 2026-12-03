import { eq } from "drizzle-orm";

import { recordDbQuery } from "../lib/dbMetrics.js";
import { getErrorMessage } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import type { Database } from "./client.js";
import { teamShards } from "./schema/global.js";

export interface ShardDirectoryCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>;
  del(key: string): Promise<unknown>;
}

export interface ShardDirectoryOptions {
  db: Database;
  shardCount: number;
  cache?: ShardDirectoryCache;
  now?: () => number;
  memoryTtlMs?: number;
  redisTtlSeconds?: number;
}

export interface ShardDirectory {
  resolve(teamId: string): Promise<number>;
  invalidate(teamId: string): Promise<void>;
}

const DEFAULT_MEMORY_TTL_MS = 5 * 60 * 1000;
const DEFAULT_REDIS_TTL_SECONDS = 60 * 60;
const KEY_PREFIX = "v1:shard-directory:";

function validateShard(shard: number, shardCount: number): number {
  if (!Number.isInteger(shard) || shard < 0 || shard >= shardCount) {
    throw new Error("team_shards row points to an unconfigured shard");
  }
  return shard;
}

export function createShardDirectory(options: ShardDirectoryOptions): ShardDirectory {
  if (!Number.isInteger(options.shardCount) || options.shardCount < 1) {
    throw new Error("shardCount must be at least 1");
  }

  const now = options.now ?? Date.now;
  const memoryTtlMs = options.memoryTtlMs ?? DEFAULT_MEMORY_TTL_MS;
  const redisTtlSeconds = options.redisTtlSeconds ?? DEFAULT_REDIS_TTL_SECONDS;
  const memory = new Map<string, { shard: number; expiresAt: number }>();

  function remember(teamId: string, shard: number): void {
    memory.set(teamId, { shard, expiresAt: now() + memoryTtlMs });
  }

  function readMemory(teamId: string): number | undefined {
    const entry = memory.get(teamId);
    if (entry === undefined) {
      return undefined;
    }
    if (entry.expiresAt <= now()) {
      memory.delete(teamId);
      return undefined;
    }
    return entry.shard;
  }

  async function readRedis(teamId: string): Promise<number | undefined> {
    if (options.cache === undefined) {
      return undefined;
    }

    try {
      const value = await options.cache.get(`${KEY_PREFIX}${teamId}`);
      if (value === null) {
        return undefined;
      }
      const shard = Number.parseInt(value, 10);
      if (!Number.isInteger(shard) || shard < 0 || shard >= options.shardCount) {
        return undefined;
      }
      return shard;
    } catch (error) {
      logger.warn("shard directory cache read failed", {
        error: getErrorMessage(error),
      });
      return undefined;
    }
  }

  async function writeRedis(teamId: string, shard: number): Promise<void> {
    if (options.cache === undefined) {
      return;
    }

    try {
      await options.cache.set(
        `${KEY_PREFIX}${teamId}`,
        String(shard),
        "EX",
        redisTtlSeconds,
      );
    } catch (error) {
      logger.warn("shard directory cache write failed", {
        error: getErrorMessage(error),
      });
    }
  }

  async function readDatabase(teamId: string): Promise<number> {
    recordDbQuery();
    const rows = await options.db
      .select({ shard: teamShards.shard })
      .from(teamShards)
      .where(eq(teamShards.teamId, teamId))
      .limit(1);
    const row = rows[0];
    return validateShard(row?.shard ?? 0, options.shardCount);
  }

  return {
    async resolve(teamId) {
      const cached = readMemory(teamId);
      if (cached !== undefined) {
        return cached;
      }

      const redisShard = await readRedis(teamId);
      if (redisShard !== undefined) {
        remember(teamId, redisShard);
        return redisShard;
      }

      const shard = await readDatabase(teamId);
      remember(teamId, shard);
      await writeRedis(teamId, shard);
      return shard;
    },

    async invalidate(teamId) {
      memory.delete(teamId);
      if (options.cache === undefined) {
        return;
      }
      try {
        await options.cache.del(`${KEY_PREFIX}${teamId}`);
      } catch (error) {
        logger.warn("shard directory cache delete failed", {
          error: getErrorMessage(error),
        });
      }
    },
  };
}
