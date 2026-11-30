import { HttpError } from "../../lib/errors.js";
import type {
  CreateDeviceInput,
  DeviceRepository,
  DeviceService,
  DeviceTokenRecord,
} from "./types.js";

export interface DeviceServiceDeps {
  repository: DeviceRepository;
  now: () => Date;
}

export function createDeviceService(deps: DeviceServiceDeps): DeviceService {
  return {
    async register(userId, input: CreateDeviceInput) {
      const id = await deps.repository.upsert({
        ...input,
        userId,
        now: deps.now(),
      });
      return { id };
    },

    async remove(userId, deviceId) {
      const removed = await deps.repository.deleteOwned(userId, deviceId);
      if (!removed) throw new HttpError(404, "Device not found");
    },

    async listTokensForUser(userId): Promise<DeviceTokenRecord[]> {
      return deps.repository.listTokensForUser(userId);
    },

    async deleteByToken(expoPushToken) {
      await deps.repository.deleteByToken(expoPushToken);
    },

    async deleteById(deviceId) {
      await deps.repository.deleteById(deviceId);
    },
  };
}
