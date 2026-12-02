import { eq, sql } from "drizzle-orm";

import type { Database } from "../../db/client.js";
import { chooseRead } from "../../db/readRouting.js";
import { settings } from "../../db/schema/global.js";
import type {
  NotificationTypes,
  SettingsPatch,
  SettingsRecord,
  SettingsRepository,
  Theme,
} from "./types.js";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function toRecord(row: {
  userId: string;
  quietEnabled: boolean;
  quietStartMin: number;
  quietEndMin: number;
  timeZone: string;
  notifTypes: unknown;
  language: string;
  theme: string;
  fieldUpdatedAt: unknown;
  updatedAt: Date;
}): SettingsRecord {
  return {
    userId: row.userId,
    quietEnabled: row.quietEnabled,
    quietStartMin: row.quietStartMin,
    quietEndMin: row.quietEndMin,
    timeZone: row.timeZone,
    notifTypes: asRecord(row.notifTypes) as unknown as NotificationTypes,
    language: row.language,
    theme: row.theme as Theme,
    fieldUpdatedAt: asRecord(row.fieldUpdatedAt),
    updatedAt: row.updatedAt,
  };
}

export function createSettingsRepository(
  database: Database,
  readDatabase: Database = database,
): SettingsRepository {
  async function find(userId: string): Promise<SettingsRecord | undefined> {
    const [row] = await chooseRead(readDatabase, database)
      .select()
      .from(settings)
      .where(eq(settings.userId, userId))
      .limit(1);
    return row === undefined ? undefined : toRecord(row);
  }

  return {
    find,

    async ensure(userId, now) {
      await database
        .insert(settings)
        .values({ userId, updatedAt: now })
        .onConflictDoNothing();
      const existing = await find(userId);
      if (existing === undefined) throw new Error("Settings insert returned no row");
      return existing;
    },

    async update(userId, patch: SettingsPatch, changedFields, now) {
      const times = Object.fromEntries(
        changedFields.map((field) => [field, now.toISOString()]),
      );
      const [row] = await database
        .update(settings)
        .set({
          ...(patch.quietEnabled !== undefined
            ? { quietEnabled: patch.quietEnabled }
            : {}),
          ...(patch.quietStartMin !== undefined
            ? { quietStartMin: patch.quietStartMin }
            : {}),
          ...(patch.quietEndMin !== undefined
            ? { quietEndMin: patch.quietEndMin }
            : {}),
          ...(patch.timeZone !== undefined ? { timeZone: patch.timeZone } : {}),
          ...(patch.notifTypes !== undefined
            ? { notifTypes: patch.notifTypes }
            : {}),
          ...(patch.language !== undefined ? { language: patch.language } : {}),
          ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
          fieldUpdatedAt: sql`${settings.fieldUpdatedAt} || ${JSON.stringify(times)}::jsonb`,
          updatedAt: now,
        })
        .where(eq(settings.userId, userId))
        .returning();

      if (row === undefined) throw new Error("Settings update returned no row");
      return toRecord(row);
    },
  };
}
