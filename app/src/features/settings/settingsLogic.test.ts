import { describe, expect, it } from 'vitest';

import { mergeSettingsPatch, parseMinuteInput } from './settingsLogic';

describe('settingsLogic', () => {
  it('merges nested notifTypes patch optimistically', () => {
    const current = {
      quietEnabled: false,
      quietStartMin: 1320,
      quietEndMin: 420,
      timeZone: 'UTC',
      notifTypes: { shift_changes: true, swaps: true, billing: true },
      language: 'en',
      theme: 'system' as const,
      fieldUpdatedAt: {},
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(mergeSettingsPatch(current, { notifTypes: { swaps: false } }).notifTypes).toEqual({
      shift_changes: true,
      swaps: false,
      billing: true,
    });
  });

  it('accepts only whole minutes from 0 to 1439', () => {
    expect(parseMinuteInput('0')).toBe(0);
    expect(parseMinuteInput('1439')).toBe(1439);
    expect(parseMinuteInput(' 420 ')).toBe(420);
    expect(parseMinuteInput('1440')).toBeNull();
    expect(parseMinuteInput('-1')).toBeNull();
    expect(parseMinuteInput('4.2')).toBeNull();
    expect(parseMinuteInput('')).toBeNull();
  });
});
