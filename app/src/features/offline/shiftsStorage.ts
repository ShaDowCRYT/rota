import AsyncStorage from '@react-native-async-storage/async-storage';

import { isCachedShifts, offlineShiftsKey, type CachedShifts } from './shiftsCache';

export async function saveShiftsCache(value: CachedShifts): Promise<void> {
  const key = offlineShiftsKey(value.teamId, value.from, value.to);
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function readShiftsCache(
  teamId: string,
  from: string,
  to: string,
): Promise<CachedShifts | null> {
  const key = offlineShiftsKey(teamId, from, to);
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isCachedShifts(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
