import { authedFetch as defaultAuthedFetch } from '../../api/authedFetch';
import { ensureOk, isRecord, parseJson } from '../../api/responses';
import type { FetchLike } from '../../api/types';
import { ApiFailure } from '../auth/errors';

export type NotificationTypes = { shift_changes: boolean; swaps: boolean; billing: boolean };
export type ThemeMode = 'light' | 'dark' | 'system';
export type SettingsView = {
  quietEnabled: boolean;
  quietStartMin: number;
  quietEndMin: number;
  timeZone: string;
  notifTypes: NotificationTypes;
  language: string;
  theme: ThemeMode;
  fieldUpdatedAt: Record<string, string>;
  updatedAt: string;
};
export type SettingsPatch = Partial<Pick<SettingsView, 'quietEnabled' | 'quietStartMin' | 'quietEndMin' | 'timeZone' | 'language' | 'theme'>> & {
  notifTypes?: Partial<NotificationTypes>;
};

const GET_SETTINGS = 'GET /me/settings';
const PATCH_SETTINGS = 'PATCH /me/settings';

function parseSettings(value: unknown): SettingsView {
  if (!isRecord(value) || !isRecord(value.notifTypes) || !isRecord(value.fieldUpdatedAt)) {
    throw new ApiFailure(200);
  }
  const n = value.notifTypes;
  if (
    typeof value.quietEnabled !== 'boolean' ||
    typeof value.quietStartMin !== 'number' ||
    typeof value.quietEndMin !== 'number' ||
    typeof value.timeZone !== 'string' ||
    typeof value.language !== 'string' ||
    (value.theme !== 'light' && value.theme !== 'dark' && value.theme !== 'system') ||
    typeof n.shift_changes !== 'boolean' ||
    typeof n.swaps !== 'boolean' ||
    typeof n.billing !== 'boolean' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new ApiFailure(200);
  }
  const fieldUpdatedAt: Record<string, string> = {};
  for (const [k, v] of Object.entries(value.fieldUpdatedAt)) {
    if (typeof v === 'string') fieldUpdatedAt[k] = v;
  }
  return {
    quietEnabled: value.quietEnabled,
    quietStartMin: value.quietStartMin,
    quietEndMin: value.quietEndMin,
    timeZone: value.timeZone,
    notifTypes: { shift_changes: n.shift_changes, swaps: n.swaps, billing: n.billing },
    language: value.language,
    theme: value.theme,
    fieldUpdatedAt,
    updatedAt: value.updatedAt,
  };
}

export async function getSettings(fetcher: FetchLike = defaultAuthedFetch): Promise<SettingsView> {
  const response = await fetcher('/me/settings', { method: 'GET' });
  await ensureOk(response, GET_SETTINGS, 'GET');
  return parseSettings(await parseJson(response));
}

export async function patchSettings(
  patch: SettingsPatch,
  fetcher: FetchLike = defaultAuthedFetch,
): Promise<SettingsView> {
  const response = await fetcher('/me/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  await ensureOk(response, PATCH_SETTINGS, 'PATCH');
  return parseSettings(await parseJson(response));
}
