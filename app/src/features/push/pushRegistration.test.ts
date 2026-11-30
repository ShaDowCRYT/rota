import { describe, expect, it, vi } from 'vitest';

import { cleanupPushDevice, registerPushDevice } from './pushRegistration';

function makeStorage(initial: { token?: string | null; deviceId?: string | null } = {}) {
  let token = initial.token ?? null;
  let deviceId = initial.deviceId ?? null;
  return {
    readToken: vi.fn(async () => token),
    writeToken: vi.fn(async (v: string) => {
      token = v;
    }),
    deleteToken: vi.fn(async () => {
      token = null;
    }),
    readDeviceId: vi.fn(async () => deviceId),
    writeDeviceId: vi.fn(async (v: string) => {
      deviceId = v;
    }),
    deleteDeviceId: vi.fn(async () => {
      deviceId = null;
    }),
    snapshot: () => ({ token, deviceId }),
  };
}

describe('pushRegistration', () => {
  it('registers device and stores ids when granted', async () => {
    const storage = makeStorage();
    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 201,
      headers: { get: () => null },
      json: async () => ({ id: 'dev-1', expoPushToken: 'ExpoPushToken[abc]', platform: 'android' }),
      text: async () => '',
    }));

    await registerPushDevice(fetcher as any, storage as any, {
      getPermission: vi.fn(async () => ({ status: 'granted' })),
      requestPermission: vi.fn(async () => ({ status: 'granted' })),
      getToken: vi.fn(async () => ({ data: 'ExpoPushToken[abc]' })),
      setChannel: vi.fn(async () => null),
      isDevice: true,
      projectId: 'proj-1',
      platformOs: 'android',
    } as any);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(storage.snapshot()).toEqual({ token: 'ExpoPushToken[abc]', deviceId: 'dev-1' });
  });

  it('does not re-register same token', async () => {
    const storage = makeStorage({ token: 'ExpoPushToken[abc]', deviceId: 'dev-1' });
    const fetcher = vi.fn();

    await registerPushDevice(fetcher as any, storage as any, {
      getPermission: vi.fn(async () => ({ status: 'granted' })),
      requestPermission: vi.fn(async () => ({ status: 'granted' })),
      getToken: vi.fn(async () => ({ data: 'ExpoPushToken[abc]' })),
      setChannel: vi.fn(async () => null),
      isDevice: true,
      projectId: 'proj-1',
      platformOs: 'android',
    } as any);

    expect(fetcher).not.toHaveBeenCalled();
  });

  it('cleans local push storage even if server delete fails', async () => {
    const storage = makeStorage({ token: 'ExpoPushToken[abc]', deviceId: 'dev-1' });
    const fetcher = vi.fn(async () => {
      throw new Error('offline');
    });

    await cleanupPushDevice(fetcher as any, storage as any);
    expect(storage.snapshot()).toEqual({ token: null, deviceId: null });
  });
});
