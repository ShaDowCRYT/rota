import { describe, expect, it } from "vitest";

import { isQuietNow, quietDelayMs, quietEndsAt } from "./quietHours.js";

const settings = {
  quietEnabled: true,
  quietStartMin: 0,
  quietEndMin: 8 * 60,
  timeZone: "UTC",
};

describe("quiet hours", () => {
  it("delays a 2am notification until quiet hours end", () => {
    const now = new Date("2026-01-15T02:00:00.000Z");

    expect(isQuietNow(settings, now)).toBe(true);
    expect(quietEndsAt(settings, now)?.toISOString()).toBe(
      "2026-01-15T08:00:00.000Z",
    );
    expect(quietDelayMs(settings, now)).toBe(6 * 60 * 60 * 1_000);
  });

  it("handles a window that crosses midnight", () => {
    const overnight = { ...settings, quietStartMin: 23 * 60, quietEndMin: 7 * 60 };
    const now = new Date("2026-01-15T02:30:00.000Z");

    expect(isQuietNow(overnight, now)).toBe(true);
    expect(quietEndsAt(overnight, now)?.toISOString()).toBe(
      "2026-01-15T07:00:00.000Z",
    );
  });

  it("treats equal start and end as never quiet", () => {
    const never = { ...settings, quietEndMin: settings.quietStartMin };

    expect(isQuietNow(never, new Date("2026-01-15T02:00:00.000Z"))).toBe(false);
    expect(quietEndsAt(never, new Date("2026-01-15T02:00:00.000Z"))).toBeUndefined();
    expect(quietDelayMs(never, new Date("2026-01-15T02:00:00.000Z"))).toBe(0);
  });

  it("respects the user time zone", () => {
    const newYork = { ...settings, timeZone: "America/New_York" };
    const twoAmNewYork = new Date("2026-01-15T07:00:00.000Z");

    expect(isQuietNow(newYork, twoAmNewYork)).toBe(true);
    expect(quietEndsAt(newYork, twoAmNewYork)?.toISOString()).toBe(
      "2026-01-15T13:00:00.000Z",
    );
  });

  it("does not delay when quiet hours are disabled", () => {
    const disabled = { ...settings, quietEnabled: false };

    expect(isQuietNow(disabled, new Date("2026-01-15T02:00:00.000Z"))).toBe(false);
    expect(quietDelayMs(disabled, new Date("2026-01-15T02:00:00.000Z"))).toBe(0);
  });
});
