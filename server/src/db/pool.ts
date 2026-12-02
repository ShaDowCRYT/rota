import { Pool } from "pg";

import { env } from "../config/env.js";
import { getErrorMessage } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { createDb, type Database } from "./client.js";

let primaryPool: Pool | undefined;
const shardPools = new Map<number, Pool>();
const shardDatabases = new Map<number, Database>();

function createPool(connectionString: string): Pool {
  const created = new Pool({
    connectionString,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  created.on("error", (error) => {
    logger.error("idle database client error", {
      error: getErrorMessage(error),
    });
  });

  return created;
}

export function getPool(): Pool {
  if (primaryPool !== undefined) {
    return primaryPool;
  }

  primaryPool = createPool(env.DATABASE_URL);
  return primaryPool;
}

export function getShardPool(shard: number): Pool {
  if (shard === 0) {
    return getPool();
  }

  const existing = shardPools.get(shard);
  if (existing !== undefined) {
    return existing;
  }

  if (shard !== 1 || env.SHARD_B_URL === undefined) {
    throw new Error("shard database is not configured");
  }

  const created = createPool(env.SHARD_B_URL);
  shardPools.set(shard, created);
  return created;
}

export function getShardDatabase(shard: number): Database {
  if (shard === 0) {
    const existing = shardDatabases.get(0);
    if (existing !== undefined) {
      return existing;
    }
    const created = createDb(getPool());
    shardDatabases.set(0, created);
    return created;
  }

  const existing = shardDatabases.get(shard);
  if (existing !== undefined) {
    return existing;
  }

  const created = createDb(getShardPool(shard));
  shardDatabases.set(shard, created);
  return created;
}

export async function closePool(): Promise<void> {
  const pools = [
    ...(primaryPool === undefined ? [] : [primaryPool]),
    ...shardPools.values(),
  ];
  primaryPool = undefined;
  shardPools.clear();
  shardDatabases.clear();

  await Promise.all(pools.map((current) => current.end()));
}

export async function checkDatabase(): Promise<void> {
  const pools = [
    getPool(),
    ...shardPools.values(),
  ];
  await Promise.all(pools.map((current) => current.query("SELECT 1")));
}
