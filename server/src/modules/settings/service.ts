import type {
  NotificationTypes,
  SettingsPatch,
  SettingsRecord,
  SettingsRepository,
  SettingsService,
  SettingsView,
} from "./types.js";

export interface SettingsServiceDeps {
  repository: SettingsRepository;
  now: () => Date;
}

const defaultNotificationTypes: NotificationTypes = {
  shift_changes: true,
  swaps: true,
  billing: true,
};

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function notificationTypes(value: Record<string, unknown>): NotificationTypes {
  return {
    shift_changes: booleanOr(value.shift_changes, true),
    swaps: booleanOr(value.swaps, true),
    billing: booleanOr(value.billing, true),
  };
}

function toView(record: SettingsRecord): SettingsView {
  const fieldUpdatedAt: Record<string, string> = {};
  for (const [field, value] of Object.entries(record.fieldUpdatedAt)) {
    if (typeof value === "string") fieldUpdatedAt[field] = value;
  }

  return {
    quietEnabled: record.quietEnabled,
    quietStartMin: record.quietStartMin,
    quietEndMin: record.quietEndMin,
    timeZone: record.timeZone,
    notifTypes: notificationTypes(record.notifTypes),
    language: record.language,
    theme: record.theme,
    fieldUpdatedAt,
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function createSettingsService(deps: SettingsServiceDeps): SettingsService {
  return {
    async get(userId) {
      return toView(await deps.repository.ensure(userId, deps.now()));
    },

    async patch(userId, input: SettingsPatch) {
      const current = await deps.repository.ensure(userId, deps.now());
      const patch: SettingsPatch = { ...input };

      if (input.notifTypes !== undefined) {
        patch.notifTypes = {
          ...defaultNotificationTypes,
          ...notificationTypes(current.notifTypes),
          ...input.notifTypes,
        };
      }

      const updated = await deps.repository.update(
        userId,
        patch,
        Object.keys(input),
        deps.now(),
      );
      return toView(updated);
    },
  };
}
