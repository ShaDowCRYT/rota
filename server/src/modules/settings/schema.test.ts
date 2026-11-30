import { describe, expect, it } from "vitest";

import { patchSettingsSchema } from "./schema.js";

describe("settings request schema", () => {
  it("accepts a valid patch", () => {
    const parsed = patchSettingsSchema.safeParse({
      quietEnabled: true,
      quietStartMin: 1380,
      quietEndMin: 420,
      timeZone: "America/New_York",
      notifTypes: { swaps: false },
      language: "en-US",
      theme: "dark",
    });

    expect(parsed.success).toBe(true);
  });

  it("rejects an empty patch or unknown fields", () => {
    expect(patchSettingsSchema.safeParse({}).success).toBe(false);
    expect(patchSettingsSchema.safeParse({ theme: "dark", extra: 1 }).success).toBe(false);
  });

  it("rejects invalid minutes, time zones, and notification groups", () => {
    expect(patchSettingsSchema.safeParse({ quietStartMin: 1440 }).success).toBe(false);
    expect(patchSettingsSchema.safeParse({ timeZone: "Mars/Base" }).success).toBe(false);
    expect(
      patchSettingsSchema.safeParse({ notifTypes: { marketing: true } }).success,
    ).toBe(false);
  });
});
