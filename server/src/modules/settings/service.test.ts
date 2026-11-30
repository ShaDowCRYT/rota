import { describe, expect, it } from "vitest";

import { createSettingsService } from "./service.js";
import type {
  SettingsPatch,
  SettingsRecord,
  SettingsRepository,
} from "./types.js";

const userId = "user-1";
const firstTime = new Date("2026-01-15T10:00:00.000Z");
const secondTime = new Date("2026-01-15T11:00:00.000Z");

class FakeSettingsRepository implements SettingsRepository {
  record: SettingsRecord = {
    userId,
    quietEnabled: false,
    quietStartMin: 0,
    quietEndMin: 8 * 60,
    timeZone: "UTC",
    notifTypes: {
      shift_changes: true,
      swaps: true,
      billing: true,
    },
    language: "en",
    theme: "system",
    fieldUpdatedAt: {},
    updatedAt: new Date("2026-01-15T00:00:00.000Z"),
  };

  async find() {
    return this.record;
  }

  async ensure() {
    return this.record;
  }

  async update(
    _userId: string,
    patch: SettingsPatch,
    changedFields: readonly string[],
    now: Date,
  ) {
    const next: SettingsRecord = {
      ...this.record,
      notifTypes: { ...this.record.notifTypes },
      fieldUpdatedAt: { ...this.record.fieldUpdatedAt },
    };

    if (patch.quietEnabled !== undefined) next.quietEnabled = patch.quietEnabled;
    if (patch.quietStartMin !== undefined) next.quietStartMin = patch.quietStartMin;
    if (patch.quietEndMin !== undefined) next.quietEndMin = patch.quietEndMin;
    if (patch.timeZone !== undefined) next.timeZone = patch.timeZone;
    if (patch.notifTypes !== undefined) {
      next.notifTypes = { ...next.notifTypes, ...patch.notifTypes };
    }
    if (patch.language !== undefined) next.language = patch.language;
    if (patch.theme !== undefined) next.theme = patch.theme;

    for (const field of changedFields) {
      next.fieldUpdatedAt[field] = now.toISOString();
    }
    next.updatedAt = now;
    this.record = next;
    return next;
  }
}

describe("settings service", () => {
  it("merges notification groups and keeps server-set field times", async () => {
    const repository = new FakeSettingsRepository();
    let now = firstTime;
    const service = createSettingsService({ repository, now: () => now });

    const first = await service.patch(userId, { notifTypes: { swaps: false } });
    expect(first.notifTypes).toEqual({
      shift_changes: true,
      swaps: false,
      billing: true,
    });
    expect(first.fieldUpdatedAt.notifTypes).toBe(firstTime.toISOString());

    now = secondTime;
    const second = await service.patch(userId, {
      timeZone: "Asia/Tokyo",
      theme: "dark",
    });
    expect(second.timeZone).toBe("Asia/Tokyo");
    expect(second.theme).toBe("dark");
    expect(second.notifTypes.swaps).toBe(false);
    expect(second.fieldUpdatedAt).toMatchObject({
      notifTypes: firstTime.toISOString(),
      timeZone: secondTime.toISOString(),
      theme: secondTime.toISOString(),
    });
    expect(second.updatedAt).toBe(secondTime.toISOString());
  });

  it("returns defaults before any patch", async () => {
    const service = createSettingsService({
      repository: new FakeSettingsRepository(),
      now: () => firstTime,
    });

    await expect(service.get(userId)).resolves.toMatchObject({
      quietEnabled: false,
      timeZone: "UTC",
      language: "en",
      theme: "system",
      notifTypes: { shift_changes: true, swaps: true, billing: true },
    });
  });
});
