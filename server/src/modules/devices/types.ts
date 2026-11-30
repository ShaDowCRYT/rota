export interface CreateDeviceInput {
  expoPushToken: string;
  platform: "android";
  deviceName?: string;
}

export interface DeviceTokenRecord {
  id: string;
  expoPushToken: string;
}

export interface DeviceRepository {
  upsert(input: CreateDeviceInput & { userId: string; now: Date }): Promise<string>;
  deleteOwned(userId: string, deviceId: string): Promise<boolean>;
  listTokensForUser(userId: string): Promise<DeviceTokenRecord[]>;
  deleteByToken(expoPushToken: string): Promise<void>;
  deleteById(deviceId: string): Promise<void>;
}

export interface DeviceService {
  register(userId: string, input: CreateDeviceInput): Promise<{ id: string }>;
  remove(userId: string, deviceId: string): Promise<void>;
  listTokensForUser(userId: string): Promise<DeviceTokenRecord[]>;
  deleteByToken(expoPushToken: string): Promise<void>;
  deleteById(deviceId: string): Promise<void>;
}
