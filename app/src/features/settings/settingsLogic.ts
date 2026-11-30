import type { SettingsPatch, SettingsView } from './settingsApi';

export function mergeSettingsPatch(current: SettingsView, patch: SettingsPatch): SettingsView {
  return {
    ...current,
    ...patch,
    notifTypes: patch.notifTypes
      ? { ...current.notifTypes, ...patch.notifTypes }
      : current.notifTypes,
  };
}

export function parseMinuteInput(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const minute = Number(trimmed);
  return Number.isInteger(minute) && minute >= 0 && minute <= 1439 ? minute : null;
}
