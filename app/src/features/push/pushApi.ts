import { authedFetch as defaultAuthedFetch } from '../../api/authedFetch';
import { ensureOk, isRecord, parseJson } from '../../api/responses';
import type { FetchLike } from '../../api/types';
import { ApiFailure } from '../auth/errors';

const REGISTER_DEVICE = 'POST /devices';
const DELETE_DEVICE = 'DELETE /devices/:id';

export type DeviceRecord = {
  id: string;
  expoPushToken: string;
  platform: 'android';
};

function parseDevice(value: unknown): DeviceRecord {
  if (!isRecord(value)) throw new ApiFailure(200);
  if (
    typeof value.id !== 'string' ||
    typeof value.expoPushToken !== 'string' ||
    value.platform !== 'android'
  ) {
    throw new ApiFailure(200);
  }
  return { id: value.id, expoPushToken: value.expoPushToken, platform: value.platform };
}

export async function registerDevice(
  expoPushToken: string,
  fetcher: FetchLike = defaultAuthedFetch,
): Promise<DeviceRecord> {
  const response = await fetcher('/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expoPushToken, platform: 'android' }),
  });
  await ensureOk(response, REGISTER_DEVICE, 'POST');
  return parseDevice(await parseJson(response));
}

export async function deleteDevice(
  deviceId: string,
  fetcher: FetchLike = defaultAuthedFetch,
): Promise<void> {
  const response = await fetcher(`/devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
  });
  await ensureOk(response, DELETE_DEVICE, 'DELETE');
}
