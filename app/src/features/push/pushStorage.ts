export type SecureStoreLike = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

export const PUSH_TOKEN_KEY = 'rota.pushToken';
export const PUSH_DEVICE_ID_KEY = 'rota.pushDeviceId';

const secureStoreAdapter: SecureStoreLike = {
  getItemAsync: async (key) => (await import('expo-secure-store')).getItemAsync(key),
  setItemAsync: async (key, value) => (await import('expo-secure-store')).setItemAsync(key, value),
  deleteItemAsync: async (key) => (await import('expo-secure-store')).deleteItemAsync(key),
};

export type PushTokenStorage = {
  readToken: () => Promise<string | null>;
  writeToken: (value: string) => Promise<void>;
  deleteToken: () => Promise<void>;
  readDeviceId: () => Promise<string | null>;
  writeDeviceId: (value: string) => Promise<void>;
  deleteDeviceId: () => Promise<void>;
};

export function createPushTokenStorage(adapter: SecureStoreLike = secureStoreAdapter): PushTokenStorage {
  return {
    readToken: () => adapter.getItemAsync(PUSH_TOKEN_KEY),
    writeToken: (value: string) => adapter.setItemAsync(PUSH_TOKEN_KEY, value),
    deleteToken: () => adapter.deleteItemAsync(PUSH_TOKEN_KEY),
    readDeviceId: () => adapter.getItemAsync(PUSH_DEVICE_ID_KEY),
    writeDeviceId: (value: string) => adapter.setItemAsync(PUSH_DEVICE_ID_KEY, value),
    deleteDeviceId: () => adapter.deleteItemAsync(PUSH_DEVICE_ID_KEY),
  };
}

export const pushTokenStorage = createPushTokenStorage();
