import { describe, expect, it } from "vitest";

import type { Database } from "./client.js";
import { configureShards, forEachShard, getShardFor } from "./shard.js";

describe("multi-shard job routing", () => {
  it("visits both shards during maintenance scans and routes notification lookups per team", async () => {
    const shard0 = { name: "shard-0" } as unknown as Database;
    const shard1 = { name: "shard-1" } as unknown as Database;

    const shardTeams = new Map<number, string[]>([
      [0, ["team-shard-0"]],
      [1, ["team-shard-1"]],
    ]);

    configureShards({
      shardCount: 2,
      getDatabase: (shard) => (shard === 0 ? shard0 : shard1),
      directory: {
        resolve: async (teamId) => (teamId === "team-shard-1" ? 1 : 0),
        invalidate: async () => {},
      },
    });

    // Maintenance job pattern: scan every shard via forEachShard
    const maintainedTeams: string[] = [];
    await forEachShard(async (_db, shard) => {
      maintainedTeams.push(...(shardTeams.get(shard) ?? []));
    });
    expect(maintainedTeams).toEqual(["team-shard-0", "team-shard-1"]);

    // Notification job pattern: route each event's teamId through getShardFor
    await expect(getShardFor("team-shard-0")).resolves.toBe(shard0);
    await expect(getShardFor("team-shard-1")).resolves.toBe(shard1);
  });
});
