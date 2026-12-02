import { describe, expect, it } from "vitest";

import type { Database } from "./client.js";
import {
  configureShards,
  fnv1a32,
  getShardFor,
  shardIndexFor,
} from "./shard.js";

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
});
