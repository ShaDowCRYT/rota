import { describe, expect, it } from 'vitest';

import { decidePushRegistration, isExpoPushToken } from './pushLogic';

describe('pushLogic', () => {
  it('registers when device, granted, projectId, and token exist', () => {
    expect(
      decidePushRegistration({
        permission: 'granted',
        isDevice: true,
        expoPushToken: 'ExpoPushToken[abc_123-XYZ]',
        projectId: '009dcb80-1175-465f-acbc-c57548985f51',
      }),
    ).toEqual({
      kind: 'register',
      expoPushToken: 'ExpoPushToken[abc_123-XYZ]',
      projectId: '009dcb80-1175-465f-acbc-c57548985f51',
    });
  });

  it('skips when not a physical device', () => {
    expect(
      decidePushRegistration({
        permission: 'granted',
        isDevice: false,
        expoPushToken: 'ExpoPushToken[abc]',
        projectId: 'proj',
      }),
    ).toEqual({ kind: 'skip', reason: 'not-device' });
  });

  it('skips when permission denied', () => {
    expect(
      decidePushRegistration({
        permission: 'denied',
        isDevice: true,
        expoPushToken: 'ExpoPushToken[abc]',
        projectId: 'proj',
      }),
    ).toEqual({ kind: 'skip', reason: 'permission-denied' });
  });

  it('validates expo push token shape', () => {
    expect(isExpoPushToken('ExponentPushToken[abc]')).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[abc_123-XYZ]')).toBe(true);
    expect(isExpoPushToken('bad')).toBe(false);
    expect(isExpoPushToken(null)).toBe(false);
  });
});
