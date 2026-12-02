import { describe, expect, it, vi } from "vitest";

import type { SqlExecutor } from "../db/types.js";
import { createActivityService } from "../modules/activity/service.js";
import type { ActivityRepository } from "../modules/activity/types.js";
import type { AuthService } from "../modules/auth/service.js";
import { NotificationCollector } from "../modules/notifications/enqueue.js";
import { createShiftsService } from "../modules/shifts/service.js";
import type { ShiftsRepository } from "../modules/shifts/types.js";
import { createSwapsService } from "../modules/swaps/service.js";
import type { SwapsRepository } from "../modules/swaps/types.js";
import { createTeamsService } from "../modules/teams/service.js";
import type { TeamsRepository, TeamsService } from "../modules/teams/types.js";
import {
  FEED_TTL_SECONDS,
  NEVER_CACHED_DOMAINS,
  ROSTER_TTL_SECONDS,
  SHIFTS_TTL_SECONDS,
  SHIFTS_VERSION_TTL_SECONDS,
  assertCacheableDomain,
  createRedisCache,
  type CacheStore,
} from "./cache.js";

function createFakeStore() {
  const data = new Map<string, { value: string; ttl: number }>();
  const store: CacheStore = {
    get: vi.fn(async (key: string) => data.get(key)?.value ?? null),
    set: vi.fn(async (key: string, value: string, _mode: "EX", seconds: number) => {
      data.set(key, { value, ttl: seconds });
      return "OK";
    }),
    del: vi.fn(async (...keys: string[]) => {
      let count = 0;
      for (const key of keys) {
        if (data.delete(key)) count += 1;
      }
      return count;
    }),
    incr: vi.fn(async (key: string) => {
      const current = Number(data.get(key)?.value ?? "0");
      const next = current + 1;
      data.set(key, { value: String(next), ttl: data.get(key)?.ttl ?? 0 });
      return next;
    }),
    expire: vi.fn(async (key: string, seconds: number) => {
      const existing = data.get(key);
      if (existing) {
        existing.ttl = seconds;
      }
      return 1;
    }),
  };
  return { store, data };
}

describe("cache module", () => {
  it("supports hit, miss, and sets TTL on every key", async () => {
    const { store, data } = createFakeStore();
    const cache = createRedisCache({ store, enabled: true });

    await expect(cache.getRoster("team-1")).resolves.toBeUndefined();
    await cache.setRoster("team-1", [{ id: "u1", email: "a@test.com", role: "owner" }]);
    await expect(cache.getRoster("team-1")).resolves.toEqual([
      { id: "u1", email: "a@test.com", role: "owner" },
    ]);
    expect(data.get("v1:roster:team-1")?.ttl).toBe(ROSTER_TTL_SECONDS);

    await cache.setShifts("team-1", "2026-01-01T00:00:00.000Z", "2026-01-08T00:00:00.000Z", undefined, []);
    await expect(
      cache.getShifts("team-1", "2026-01-01T00:00:00.000Z", "2026-01-08T00:00:00.000Z"),
    ).resolves.toEqual([]);
    const shiftEntry = [...data.entries()].find(([k]) => k.startsWith("v1:shifts:team-1:v"));
    expect(shiftEntry?.[1].ttl).toBe(SHIFTS_TTL_SECONDS);

    await cache.setFeedFirstPage("team-1", 20, { items: [], nextCursor: null });
    await expect(cache.getFeedFirstPage("team-1", 20)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(data.get("v1:feed:team-1:limit:20")?.ttl).toBe(FEED_TTL_SECONDS);

    await cache.invalidateShifts("team-1");
    expect(data.get("v1:shifts:ver:team-1")?.ttl).toBe(SHIFTS_VERSION_TTL_SECONDS);
  });

  it("enforces the never-cached domains list", () => {
    for (const domain of NEVER_CACHED_DOMAINS) {
      expect(() => assertCacheableDomain(domain)).toThrow(/forbidden/i);
    }
  });

  it("fails open when Redis throws on get, set, del, or incr", async () => {
    const failingStore: CacheStore = {
      get: async () => {
        throw new Error("redis down");
      },
      set: async () => {
        throw new Error("redis down");
      },
      del: async () => {
        throw new Error("redis down");
      },
      incr: async () => {
        throw new Error("redis down");
      },
      expire: async () => {
        throw new Error("redis down");
      },
    };
    const cache = createRedisCache({ store: failingStore, enabled: true });

    await expect(cache.getRoster("team-1")).resolves.toBeUndefined();
    await expect(cache.setRoster("team-1", [])).resolves.toBeUndefined();
    await expect(cache.invalidateRoster("team-1")).resolves.toBeUndefined();
    await expect(cache.getShifts("team-1", "a", "b")).resolves.toBeUndefined();
    await expect(cache.invalidateShifts("team-1")).resolves.toBeUndefined();
    await expect(cache.getFeedFirstPage("team-1", 20)).resolves.toBeUndefined();
    await expect(cache.invalidateFeed("team-1")).resolves.toBeUndefined();
  });

  it("bypasses every read and write when CACHE_ENABLED=false", async () => {
    const { store } = createFakeStore();
    const cache = createRedisCache({ store, enabled: false });

    await cache.setRoster("team-1", [{ id: "u1", email: "a@test.com", role: "owner" }]);
    await expect(cache.getRoster("team-1")).resolves.toBeUndefined();
    await cache.invalidateRoster("team-1");
    expect(store.get).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
    expect(store.del).not.toHaveBeenCalled();
  });

  it("invalidates roster on role change and member removal", async () => {
    const { store } = createFakeStore();
    const cache = createRedisCache({ store, enabled: true });

    const repository = {
      listMemberships: vi.fn(async () => [{ userId: "u1", role: "staff" as const }]),
      findMembership: vi.fn(async () => ({ teamId: "t1", userId: "u1", role: "staff" as const })),
      updateRole: vi.fn(async () => {}),
      removeMembership: vi.fn(async () => {}),
      removeUserTeam: vi.fn(async () => {}),
    } as unknown as TeamsRepository;

    const authService = {
      loadUserById: async () => ({ id: "u1", email: "u1@test.com" }),
    } as unknown as AuthService;

    const service = createTeamsService({
      repository,
      authService,
      inviteTtlDays: 7,
      cache,
    });

    await service.getMembers("t1");
    await service.getMembers("t1");
    expect(repository.listMemberships).toHaveBeenCalledTimes(1);

    await service.changeRole("t1", "u1", "manager");
    await service.getMembers("t1");
    expect(repository.listMemberships).toHaveBeenCalledTimes(2);

    await service.removeMember("t1", "u1");
    await service.getMembers("t1");
    expect(repository.listMemberships).toHaveBeenCalledTimes(3);
  });

  it("invalidates shift calendar on shift writes and swap approval, and never caches cursor feed pages", async () => {
    const { store } = createFakeStore();
    const cache = createRedisCache({ store, enabled: true });

    const activityRepo = {
      append: vi.fn(async () => "ev-1"),
      list: vi.fn(async () => ({ rows: [], hasMore: false })),
      cursorTimeIsValid: vi.fn(async () => true),
      findById: vi.fn(async () => undefined),
    } as unknown as ActivityRepository;

    const activityService = createActivityService(activityRepo, cache);
    await activityService.list("t1", undefined, 20);
    await activityService.list("t1", undefined, 20);
    expect(activityRepo.list).toHaveBeenCalledTimes(1);

    // Cursor page is never cached
    const cursor = Buffer.from(
      JSON.stringify({
        t: "2026-01-01 00:00:00Z",
        i: "11111111-1111-4111-8111-111111111111",
      }),
    ).toString("base64url");
    await activityService.list("t1", cursor, 20);
    await activityService.list("t1", cursor, 20);
    expect(activityRepo.list).toHaveBeenCalledTimes(3);

    // NotificationCollector.flush() invalidates feed first page after commit
    const collector = new NotificationCollector(
      { enqueueNotification: async () => {} },
      cache,
    );
    await collector.record(activityService, {} as SqlExecutor, {
      teamId: "t1",
      type: "shift_created",
      actorId: "u1",
      payload: {},
    });
    await collector.flush();
    await activityService.list("t1", undefined, 20);
    expect(activityRepo.list).toHaveBeenCalledTimes(4);

    // Shifts cache + invalidation on shift create and swap approval
    const from = new Date("2026-02-01T00:00:00.000Z");
    const to = new Date("2026-02-08T00:00:00.000Z");
    const shiftRecord = {
      id: "s1",
      teamId: "t1",
      assigneeId: "u1",
      startsAt: new Date("2026-02-02T09:00:00.000Z"),
      endsAt: new Date("2026-02-02T17:00:00.000Z"),
      createdBy: "u1",
      createdAt: from,
      updatedAt: from,
    };

    const shiftsRepo = {
      lockAssignee: async () => {},
      findOverlap: async () => false,
      create: async () => shiftRecord,
      find: async () => shiftRecord,
      list: vi.fn(async () => [shiftRecord]),
      update: async () => ({ shift: shiftRecord, cancelledSwapId: null }),
      remove: async () => true,
    } as unknown as ShiftsRepository;

    const teamsService = {
      getMembership: async () => ({ teamId: "t1", userId: "u1", role: "staff" as const }),
    } as unknown as TeamsService;

    const shiftsService = createShiftsService({
      repository: shiftsRepo,
      activity: activityService,
      notifications: { enqueueNotification: async () => {} },
      teamsService,
      transactions: async (_teamId, work) => work({} as SqlExecutor),
      now: () => from,
      cache,
    });

    await shiftsService.list("t1", "u1", { from, to, mine: false });
    await shiftsService.list("t1", "u1", { from, to, mine: false });
    expect(shiftsRepo.list).toHaveBeenCalledTimes(1);

    await shiftsService.create("t1", "u1", {
      assigneeId: "u1",
      startsAt: shiftRecord.startsAt,
      endsAt: shiftRecord.endsAt,
    });
    await shiftsService.list("t1", "u1", { from, to, mine: false });
    expect(shiftsRepo.list).toHaveBeenCalledTimes(2);

    const swapsRepo = {
      find: async () => ({
        id: "sw1",
        teamId: "t1",
        shiftId: "s1",
        requesterId: "u1",
        targetId: "u2",
        status: "pending" as const,
        decidedBy: null,
        decidedAt: null,
        createdAt: from,
      }),
      decide: async () => ({
        kind: "decided" as const,
        request: {
          id: "sw1",
          teamId: "t1",
          shiftId: "s1",
          requesterId: "u1",
          targetId: "u2",
          status: "approved" as const,
          decidedBy: "u3",
          decidedAt: from,
          createdAt: from,
        },
        shift: shiftRecord,
      }),
    } as unknown as SwapsRepository;

    const swapsService = createSwapsService({
      repository: swapsRepo,
      activity: activityService,
      notifications: { enqueueNotification: async () => {} },
      teamsService,
      transactions: async (_teamId, work) => work({} as SqlExecutor),
      now: () => from,
      cache,
    });

    await swapsService.decide("t1", "u3", "sw1", "approved", "u2");
    await shiftsService.list("t1", "u1", { from, to, mine: false });
    expect(shiftsRepo.list).toHaveBeenCalledTimes(3);
  });
});
