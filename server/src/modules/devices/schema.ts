import { z } from "zod";

export const expoPushTokenSchema = z.string().regex(
  /^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/,
);

export const createDeviceSchema = z
  .object({
    expoPushToken: expoPushTokenSchema,
    platform: z.literal("android"),
    deviceName: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const deviceIdSchema = z.string().uuid();
