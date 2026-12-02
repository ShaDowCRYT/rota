import { and, eq } from "drizzle-orm";

import type { Database } from "../../db/client.js";
import { chooseRead } from "../../db/readRouting.js";
import { devices } from "../../db/schema/global.js";
import type { DeviceRepository, DeviceTokenRecord } from "./types.js";

export function createDeviceRepository(
  database: Database,
  readDatabase: Database = database,
): DeviceRepository {
  return {
    async upsert(input) {
      const [row] = await database
        .insert(devices)
        .values({
          userId: input.userId,
          expoPushToken: input.expoPushToken,
          platform: input.platform,
          deviceName: input.deviceName ?? null,
          lastSeenAt: input.now,
        })
        .onConflictDoUpdate({
          target: devices.expoPushToken,
          set: {
            userId: input.userId,
            platform: input.platform,
            deviceName: input.deviceName ?? null,
            lastSeenAt: input.now,
          },
        })
        .returning({ id: devices.id });

      if (row === undefined) throw new Error("Device upsert returned no row");
      return row.id;
    },

    async deleteOwned(userId, deviceId) {
      const rows = await database
        .delete(devices)
        .where(and(eq(devices.userId, userId), eq(devices.id, deviceId)))
        .returning({ id: devices.id });
      return rows.length > 0;
    },

    async listTokensForUser(userId) {
      const rows = await chooseRead(readDatabase, database)
        .select({ id: devices.id, expoPushToken: devices.expoPushToken })
        .from(devices)
        .where(eq(devices.userId, userId));
      return rows as DeviceTokenRecord[];
    },

    async deleteByToken(expoPushToken) {
      await database.delete(devices).where(eq(devices.expoPushToken, expoPushToken));
    },

    async deleteById(deviceId) {
      await database.delete(devices).where(eq(devices.id, deviceId));
    },
  };
}
