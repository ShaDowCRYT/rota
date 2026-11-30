import { Router } from "express";

import { HttpError } from "../../lib/errors.js";
import { requireAuth } from "../../middleware/auth.js";
import {
  settingsPatchRateLimit,
  type RateLimiter,
} from "../../middleware/rateLimit.js";
import type { AuthService } from "../auth/service.js";
import { patchSettingsSchema } from "./schema.js";
import type { SettingsService } from "./types.js";

export function createSettingsRouter(
  authService: AuthService,
  service: SettingsService,
  limiter: RateLimiter,
): Router {
  const router = Router();

  router.get("/me/settings", requireAuth(authService), async (req, res, next) => {
    if (req.user === undefined) {
      next(new HttpError(401, "Unauthorized"));
      return;
    }

    try {
      res.json(await service.get(req.user.id));
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    "/me/settings",
    requireAuth(authService),
    settingsPatchRateLimit(limiter),
    async (req, res, next) => {
      const parsed = patchSettingsSchema.safeParse(req.body);
      if (req.user === undefined || !parsed.success) {
        next(new HttpError(400, "Invalid request"));
        return;
      }

      try {
        res.json(await service.patch(req.user.id, parsed.data));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
