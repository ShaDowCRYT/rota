import { Router } from "express";

import { HttpError } from "../../lib/errors.js";
import { requireAuth } from "../../middleware/auth.js";
import {
  deviceRegisterRateLimit,
  type RateLimiter,
} from "../../middleware/rateLimit.js";
import type { AuthService } from "../auth/service.js";
import { createDeviceSchema, deviceIdSchema } from "./schema.js";
import type { DeviceService } from "./types.js";

export function createDevicesRouter(
  authService: AuthService,
  service: DeviceService,
  limiter: RateLimiter,
): Router {
  const router = Router();

  router.post(
    "/devices",
    requireAuth(authService),
    deviceRegisterRateLimit(limiter),
    async (req, res, next) => {
      const parsed = createDeviceSchema.safeParse(req.body);
      if (req.user === undefined || !parsed.success) {
        next(new HttpError(400, "Invalid request"));
        return;
      }

      try {
        res.status(201).json(await service.register(req.user.id, parsed.data));
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    "/devices/:id",
    requireAuth(authService),
    async (req, res, next) => {
      const parsed = deviceIdSchema.safeParse(req.params.id);
      if (req.user === undefined || !parsed.success) {
        next(new HttpError(400, "Invalid request"));
        return;
      }

      try {
        await service.remove(req.user.id, parsed.data);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
