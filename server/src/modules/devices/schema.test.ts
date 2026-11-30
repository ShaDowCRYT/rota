import { describe, expect, it } from "vitest";

import { createDeviceSchema, deviceIdSchema } from "./schema.js";

describe("device request schema", () => {
  it("accepts an Android Expo token", () => {
    expect(
      createDeviceSchema.safeParse({
        expoPushToken: "ExpoPushToken[abc123_-]",
        platform: "android",
        deviceName: "Phone",
      }).success,
    ).toBe(true);
  });

  it("rejects a bad token, another platform, or unknown fields", () => {
    expect(
      createDeviceSchema.safeParse({
        expoPushToken: "not-a-token",
        platform: "android",
      }).success,
    ).toBe(false);
    expect(
      createDeviceSchema.safeParse({
        expoPushToken: "ExpoPushToken[abc]",
        platform: "ios",
      }).success,
    ).toBe(false);
    expect(
      createDeviceSchema.safeParse({
        expoPushToken: "ExpoPushToken[abc]",
        platform: "android",
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("requires a UUID when deleting a device", () => {
    expect(deviceIdSchema.safeParse("11111111-1111-4111-8111-111111111111").success).toBe(
      true,
    );
    expect(deviceIdSchema.safeParse("device-1").success).toBe(false);
  });
});
