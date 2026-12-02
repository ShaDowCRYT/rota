import { getErrorMessage } from "./errors.js";
import { logger } from "./logger.js";
import type { ActivityPage } from "../modules/activity/types.js";
import type { ShiftView } from "../modules/shifts/types.js";
import type { MemberView } from "../modules/teams/types.js";

export const CACHE_KEY_PREFIX = "v1:";
export const ROSTER_TTL_SECONDS = 60;
export const SHIFTS_TTL_SECONDS = 30;
export const SHIFTS_VERSION_TTL_SECONDS = 86_400;
export const FEED_TTL_SECONDS = 15;
export const CACHEABLE_FEED_LIMITS = new Set([20, 50]);

export const CACHEABLE_DOMAINS = ["roster", "shifts", "feed"] as const;
export type CacheableDomain = (typeof CACHEABLE_DOMAINS)[number];

export const NEVER_CACHED_DOMAINS = [
  "subscriptions",
  "payment_status",
  "credit_balances",
  "idempotency_keys",
  "webhook_events",
  "tokens",
  "settings",
] as const;

const CACHEABLE_SET = new Set<string>(CACHEABLE_DOMAINS);

export function assertCacheableDomain(domain: string): asserts domain is CacheableDomain {
  if (!CACHEABLE_SET.has(domain)) {
    throw new Error(`Caching is forbidden for domain: ${domain}`);
  }
}

export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

export interface AppCache {
  readonly enabled: boolean;
  getRoster(teamId: string): Promise<MemberView[] | undefined>;
  setRoster(teamId: string, members: readonly MemberView[]): Promise<void>;
  invalidateRoster(teamId: string): Promise<void>;
  getShifts(
    teamId: string,
    fromIso: string,
    toIso: string,
    assigneeId?: string,
  ): Promise<ShiftView[] | undefined>;
  setShifts(
    teamId: string,
    fromIso: string,
    toIso: string,
    assigneeId: string | undefined,
    shifts: readonly ShiftView[],
  ): Promise<void>;
  invalidateShifts(teamId: string): Promise<void>;
  getFeedFirstPage(teamId: string, limit: number): Promise<ActivityPage | undefined>;
  setFeedFirstPage(teamId: string, limit: number, page: ActivityPage): Promise<void>;
  invalidateFeed(teamId: string): Promise<void>;
}

export function rosterCacheKey(teamId: string): string {
  return `${CACHE_KEY_PREFIX}roster:${teamId}`;
}

export function shiftsVersionKey(teamId: string): string {
  return `${CACHE_KEY_PREFIX}shifts:ver:${teamId}`;
}

export function shiftsCacheKey(
  teamId: string,
  version: string,
  fromIso: string,
  toIso: string,
  assigneeId?: string,
): string {
  return `${CACHE_KEY_PREFIX}shifts:${teamId}:v${version}:${fromIso}:${toIso}:${assigneeId ?? "all"}`;
}

export function feedCacheKey(teamId: string, limit: number): string {
  return `${CACHE_KEY_PREFIX}feed:${teamId}:limit:${limit}`;
}

function logCacheFailure(operation: string, key: string, error: unknown): void {
  logger.warn("cache operation failed; falling back to database", {
    operation,
    key,
    error: getErrorMessage(error),
  });
}

export function createDisabledCache(): AppCache {
  return {
    enabled: false,
    getRoster: async () => undefined,
    setRoster: async () => {},
    invalidateRoster: async () => {},
    getShifts: async () => undefined,
    setShifts: async () => {},
    invalidateShifts: async () => {},
    getFeedFirstPage: async () => undefined,
    setFeedFirstPage: async () => {},
    invalidateFeed: async () => {},
  };
}

export function createRedisCache(options: {
  store: CacheStore | undefined;
  enabled: boolean;
}): AppCache {
  if (!options.enabled || options.store === undefined) {
    return createDisabledCache();
  }

  const store = options.store;

  async function readJson<T>(domain: CacheableDomain, key: string): Promise<T | undefined> {
    assertCacheableDomain(domain);
    try {
      const raw = await store.get(key);
      if (raw === null) {
        return undefined;
      }
      return JSON.parse(raw) as T;
    } catch (error) {
      logCacheFailure("get", key, error);
      return undefined;
    }
  }

  async function writeJson(
    domain: CacheableDomain,
    key: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    assertCacheableDomain(domain);
    try {
      await store.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch (error) {
      logCacheFailure("set", key, error);
    }
  }

  async function readShiftsVersion(teamId: string): Promise<string | undefined> {
    const verKey = shiftsVersionKey(teamId);
    try {
      const existing = await store.get(verKey);
      return existing ?? "0";
    } catch (error) {
      logCacheFailure("get", verKey, error);
      return undefined;
    }
  }

  return {
    enabled: true,

    getRoster(teamId) {
      return readJson<MemberView[]>("roster", rosterCacheKey(teamId));
    },

    setRoster(teamId, members) {
      return writeJson("roster", rosterCacheKey(teamId), members, ROSTER_TTL_SECONDS);
    },

    async invalidateRoster(teamId) {
      const key = rosterCacheKey(teamId);
      try {
        await store.del(key);
      } catch (error) {
        logCacheFailure("del", key, error);
      }
    },

    async getShifts(teamId, fromIso, toIso, assigneeId) {
      const version = await readShiftsVersion(teamId);
      if (version === undefined) {
        return undefined;
      }
      return readJson<ShiftView[]>(
        "shifts",
        shiftsCacheKey(teamId, version, fromIso, toIso, assigneeId),
      );
    },

    async setShifts(teamId, fromIso, toIso, assigneeId, shifts) {
      const version = await readShiftsVersion(teamId);
      if (version === undefined) {
        return;
      }
      await writeJson(
        "shifts",
        shiftsCacheKey(teamId, version, fromIso, toIso, assigneeId),
        shifts,
        SHIFTS_TTL_SECONDS,
      );
    },

    async invalidateShifts(teamId) {
      const verKey = shiftsVersionKey(teamId);
      try {
        await store.incr(verKey);
        await store.expire(verKey, SHIFTS_VERSION_TTL_SECONDS);
      } catch (error) {
        logCacheFailure("incr", verKey, error);
      }
    },

    async getFeedFirstPage(teamId, limit) {
      if (!CACHEABLE_FEED_LIMITS.has(limit)) {
        return undefined;
      }
      return readJson<ActivityPage>("feed", feedCacheKey(teamId, limit));
    },

    async setFeedFirstPage(teamId, limit, page) {
      if (!CACHEABLE_FEED_LIMITS.has(limit)) {
        return;
      }
      await writeJson("feed", feedCacheKey(teamId, limit), page, FEED_TTL_SECONDS);
    },

    async invalidateFeed(teamId) {
      const keys = [feedCacheKey(teamId, 20), feedCacheKey(teamId, 50)];
      try {
        await store.del(...keys);
      } catch (error) {
        logCacheFailure("del", keys[0], error);
      }
    },
  };
}

let activeCache: AppCache = createDisabledCache();

export function configureCache(cache: AppCache): void {
  activeCache = cache;
}

export function getCache(): AppCache {
  return activeCache;
}
