import { describe, expect, it } from 'vitest';
import { isCachedShifts, offlineShiftsKey } from './shiftsCache';

describe('shiftsCache', () => {
  it('builds stable key', () => {
    expect(offlineShiftsKey('t1', 'a', 'b')).toBe('rota.offline.shifts.t1.a.b');
  });
  it('validates cached shape', () => {
    expect(isCachedShifts({ teamId: 't', from: 'a', to: 'b', savedAt: 's', shifts: [] })).toBe(true);
    expect(isCachedShifts({})).toBe(false);
  });
});
