export type CachedShifts = {
  teamId: string;
  from: string;
  to: string;
  savedAt: string;
  shifts: unknown[];
};

export const OFFLINE_SHIFTS_KEY_PREFIX = 'rota.offline.shifts';

export function offlineShiftsKey(teamId: string, from: string, to: string): string {
  return `${OFFLINE_SHIFTS_KEY_PREFIX}.${teamId}.${from}.${to}`;
}

export function isCachedShifts(value: unknown): value is CachedShifts {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.teamId === 'string' &&
    typeof v.from === 'string' &&
    typeof v.to === 'string' &&
    typeof v.savedAt === 'string' &&
    Array.isArray(v.shifts)
  );
}
