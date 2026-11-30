import { and, eq } from "drizzle-orm";

import type { Database } from "../../db/client.js";
import { notificationLog } from "../../db/schema/global.js";
import type { NotificationLogRepository } from "./types.js";

export function createNotificationLogRepository(
  database: Database,
): NotificationLogRepository {
  return {
    async has(eventId, userId) {
      const rows = await database
        .select({ eventId: notificationLog.eventId })
        .from(notificationLog)
        .where(
          and(
            eq(notificationLog.eventId, eventId),
            eq(notificationLog.userId, userId),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },

    async mark(eventId, userId) {
      await database
        .insert(notificationLog)
        .values({ eventId, userId })
        .onConflictDoNothing();
    },
  };
}
