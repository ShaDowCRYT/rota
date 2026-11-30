import type { FetchLike } from '../../api/types';
import { deleteDevice, registerDevice } from './pushApi';
import { decidePushRegistration, isExpoPushToken } from './pushLogic';
import { pushTokenStorage, type PushTokenStorage } from './pushStorage';

const ANDROID_CHANNEL_ID = 'default';

export type PushRuntime = {
  getPermission: () => Promise<{ status: string }>;
  requestPermission: () => Promise<{ status: string }>;
  getToken: (input: { projectId: string }) => Promise<{ data: string }>;
  setChannel: (id: string, config: { name: string; importance: number }) => Promise<unknown>;
  isDevice: boolean;
  projectId: string | null;
  platformOs: string;
};

export async function getDefaultPushRuntime(): Promise<PushRuntime> {
  const [{ default: Constants }, Device, Notifications, { Platform }] = await Promise.all([
    import('expo-constants'),
    import('expo-device'),
    import('expo-notifications'),
    import('react-native'),
  ]);
  return {
    getPermission: Notifications.getPermissionsAsync,
    requestPermission: Notifications.requestPermissionsAsync,
    getToken: Notifications.getExpoPushTokenAsync,
    setChannel: Notifications.setNotificationChannelAsync,
    isDevice: Device.isDevice,
    projectId:
      typeof Constants.expoConfig?.extra?.eas?.projectId === 'string'
        ? Constants.expoConfig.extra.eas.projectId
        : null,
    platformOs: Platform.OS,
  };
}

export async function configurePushChannel(runtime?: PushRuntime): Promise<void> {
  const r = runtime ?? (await getDefaultPushRuntime());
  if (r.platformOs !== 'android') return;
  await r.setChannel(ANDROID_CHANNEL_ID, {
    name: 'Default',
    importance: 3,
  });
}

export async function registerPushDevice(
  fetcher: FetchLike,
  storage: PushTokenStorage = pushTokenStorage,
  runtime?: PushRuntime,
): Promise<void> {
  const r = runtime ?? (await getDefaultPushRuntime());
  if (r.platformOs !== 'android') return;

  const permissionResult = await r.getPermission();
  let permission = permissionResult.status;
  if (permission !== 'granted') {
    const requested = await r.requestPermission();
    permission = requested.status;
  }

  let expoPushToken: string | null = null;
  if (permission === 'granted' && r.isDevice && r.projectId) {
    const token = await r.getToken({ projectId: r.projectId });
    expoPushToken = isExpoPushToken(token.data) ? token.data : null;
  }

  const decision = decidePushRegistration({
    permission: permission as 'granted' | 'denied' | 'undetermined',
    isDevice: r.isDevice,
    expoPushToken,
    projectId: r.projectId,
  });
  if (decision.kind !== 'register') return;

  const storedToken = await storage.readToken();
  const storedDeviceId = await storage.readDeviceId();
  if (storedToken === decision.expoPushToken && storedDeviceId) return;

  const device = await registerDevice(decision.expoPushToken, fetcher);
  await storage.writeToken(decision.expoPushToken);
  await storage.writeDeviceId(device.id);
}

export async function cleanupPushDevice(
  fetcher: FetchLike,
  storage: PushTokenStorage = pushTokenStorage,
): Promise<void> {
  const deviceId = await storage.readDeviceId();
  if (deviceId) {
    try {
      await deleteDevice(deviceId, fetcher);
    } catch {
      // Local cleanup still happens; server will also clean invalid tokens on receipts.
    }
  }
  await storage.deleteToken();
  await storage.deleteDeviceId();
}
