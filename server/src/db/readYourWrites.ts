import { getErrorMessage } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export interface ReadYourWritesCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>;
}

export interface ReadYourWrites {
  isRecentWrite(userId: string): Promise<boolean>;
  markWrite(userId: string): Promise<void>;
}

const KEY_PREFIX = "ryow:";
const DEFAULT_TTL_SECONDS = 5;

export function createRedisReadYourWrites(
  cache: ReadYourWritesCache,
  ttlSeconds = DEFAULT_TTL_SECONDS,
): ReadYourWrites {
  return {
    async isRecentWrite(userId) {
      try {
        return (await cache.get(`${KEY_PREFIX}${userId}`)) !== null;
      } catch (error) {
        logger.warn("read-your-own-writes check failed; using primary", {
          error: getErrorMessage(error),
        });
        return true;
      }
    },

    async markWrite(userId) {
      try {
        await cache.set(`${KEY_PREFIX}${userId}`, "1", "EX", ttlSeconds);
      } catch (error) {
        logger.warn("read-your-own-writes marker failed", {
          error: getErrorMessage(error),
        });
      }
    },
  };
}

const noTracking: ReadYourWrites = {
  isRecentWrite: async () => false,
  markWrite: async () => {},
};

let currentTracking: ReadYourWrites = noTracking;

export function configureReadYourWrites(tracking: ReadYourWrites): void {
  currentTracking = tracking;
}

export function isRecentWrite(userId: string): Promise<boolean> {
  return currentTracking.isRecentWrite(userId);
}

export function markWrite(userId: string): Promise<void> {
  return currentTracking.markWrite(userId);
}
