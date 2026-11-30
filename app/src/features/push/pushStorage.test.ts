import { describe, expect, it, vi } from 'vitest';

import { createPushTokenStorage, PUSH_DEVICE_ID_KEY, PUSH_TOKEN_KEY } from './pushStorage';

describe('pushTokenStorage', () => {
  it('stores token and device id in secure storage adapter', async () => {
    const map = new Map<string, string>();
    const adapter = {
      getItemAsync: vi.fn(async (key: string) => map.get(key) ?? null),
      setItemAsync: vi.fn(async (key: string, value: string) => {
        map.set(key, value);
      }),
      deleteItemAsync: vi.fn(async (key: string) => {
        map.delete(key);
      }),
    };
    const storage = createPushTokenStorage(adapter);

    await storage.writeToken('ExpoPushToken[abc]');
    await storage.writeDeviceId('device-1');
    expect(await storage.readToken()).toBe('ExpoPushToken[abc]');
    expect(await storage.readDeviceId()).toBe('device-1');
    await storage.deleteToken();
    await storage.deleteDeviceId();
    expect(map.has(PUSH_TOKEN_KEY)).toBe(false);
    expect(map.has(PUSH_DEVICE_ID_KEY)).toBe(false);
  });
});
