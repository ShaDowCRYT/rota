import type { Database } from "./client.js";
import { type ReadConsistency, shouldUsePrimary } from "./readRouting.js";
import type { ShardDirectory } from "./shardDirectory.js";

export type DatabaseMode = "read" | "write";

export interface DirectoryShardConfiguration {
  shardCount: number;
  getDatabase: (shard: number, mode: DatabaseMode) => Database;
  directory?: ShardDirectory;
}

type ShardConfiguration = readonly Database[] | DirectoryShardConfiguration;

function isDirectoryConfiguration(
  configuration: ShardConfiguration,
): configuration is DirectoryShardConfiguration {
  return !Array.isArray(configuration);
}

interface ActiveShardConfiguration {
  shardCount: number;
  getDatabase: (shard: number, mode: DatabaseMode) => Database;
  directory?: ShardDirectory;
  staticDatabases?: readonly Database[];
}

let currentConfiguration: ActiveShardConfiguration | undefined;

export function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (const byte of Buffer.from(value, "utf8")) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function shardIndexFor(teamId: string, shardCount: number): number {
  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error("shardCount must be at least 1");
  }

  return fnv1a32(teamId) % shardCount;
}

function activeConfiguration(): ActiveShardConfiguration {
  if (currentConfiguration === undefined) {
    throw new Error("shard router is not configured");
  }
  return currentConfiguration;
}

export function configureShards(configuration: ShardConfiguration): void {
  if (!isDirectoryConfiguration(configuration)) {
    if (configuration.length === 0) {
      throw new Error("at least one shard database is required");
    }
    currentConfiguration = {
      shardCount: configuration.length,
      getDatabase: (shard) => {
        const database = configuration[shard];
        if (database === undefined) {
          throw new Error("shard database not found");
        }
        return database;
      },
      staticDatabases: configuration,
    };
    return;
  }

  if (
    !Number.isInteger(configuration.shardCount) ||
    configuration.shardCount < 1
  ) {
    throw new Error("shardCount must be at least 1");
  }
  currentConfiguration = {
    shardCount: configuration.shardCount,
    getDatabase: configuration.getDatabase,
    ...(configuration.directory === undefined
      ? {}
      : { directory: configuration.directory }),
  };
}

export function getShardCount(): number {
  return activeConfiguration().shardCount;
}

export function getShardDatabaseForIndex(
  shard: number,
  mode: DatabaseMode = "write",
): Database {
  const configuration = activeConfiguration();
  if (!Number.isInteger(shard) || shard < 0 || shard >= configuration.shardCount) {
    throw new Error("shard database not found");
  }
  return configuration.getDatabase(shard, mode);
}

async function shardFor(teamId: string, mode: DatabaseMode): Promise<Database> {
  const configuration = activeConfiguration();
  const shard =
    configuration.directory === undefined
      ? shardIndexFor(teamId, configuration.shardCount)
      : await configuration.directory.resolve(teamId);

  return configuration.getDatabase(shard, mode);
}

export function getShardFor(teamId: string): Promise<Database> {
  return shardFor(teamId, "write");
}

export function getShardForRead(
  teamId: string,
  consistency?: ReadConsistency,
): Promise<Database> {
  return shardFor(teamId, shouldUsePrimary(consistency) ? "write" : "read");
}

export async function forEachShard(
  callback: (database: Database, shard: number) => Promise<void>,
): Promise<void> {
  const configuration = activeConfiguration();
  for (let shard = 0; shard < configuration.shardCount; shard += 1) {
    await callback(configuration.getDatabase(shard, "write"), shard);
  }
}

export function getAllShards(): readonly Database[] {
  const configuration = activeConfiguration();
  if (configuration.staticDatabases !== undefined) {
    return configuration.staticDatabases;
  }

  return Array.from({ length: configuration.shardCount }, (_, shard) =>
    configuration.getDatabase(shard, "write"),
  );
}
