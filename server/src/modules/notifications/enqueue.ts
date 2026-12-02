import type { SqlExecutor } from "../../db/types.js";
import type { NotificationQueue } from "../../jobs/pushQueueAdapter.js";
import { type AppCache, getCache } from "../../lib/cache.js";
import { logger } from "../../lib/logger.js";
import type {
  ActivityEventInput,
  ActivityService,
} from "../activity/types.js";

export interface PendingNotification {
  eventId: string;
  teamId: string;
}

export interface NotificationEnqueuer {
  enqueueNotification(eventId: string, teamId: string): Promise<void>;
}

export function createNotificationEnqueuer(
  queue: NotificationQueue | undefined,
): NotificationEnqueuer {
  return {
    async enqueueNotification(eventId, teamId) {
      if (queue === undefined) {
        logger.warn("notification enqueue skipped", { count: 1, stage: "unavailable" });
        return;
      }

      try {
        await queue.enqueueEvent({ kind: "notify", eventId, teamId });
      } catch {
        logger.warn("notification enqueue failed", { count: 1, stage: "queue" });
      }
    },
  };
}

export class NotificationCollector {
  private readonly pending: PendingNotification[] = [];

  constructor(
    private readonly enqueuer: NotificationEnqueuer,
    private readonly cache?: AppCache,
  ) {}

  async record(
    activity: ActivityService,
    executor: SqlExecutor,
    event: ActivityEventInput,
  ): Promise<void> {
    const eventId = await activity.record(executor, event);
    this.pending.push({ eventId, teamId: event.teamId });
  }

  async flush(): Promise<void> {
    const pending = [...this.pending];
    this.pending.length = 0;
    const cache = this.cache ?? getCache();
    const teamIds = new Set(pending.map((item) => item.teamId));
    for (const teamId of teamIds) {
      await cache.invalidateFeed(teamId);
    }
    for (const item of pending) {
      await this.enqueuer.enqueueNotification(item.eventId, item.teamId);
    }
  }
}
