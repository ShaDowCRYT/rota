import type { RequestHandler } from "express";

import { runWithReadRouting } from "../db/readRouting.js";
import { isRecentWrite, markWrite } from "../db/readYourWrites.js";
import { HttpError } from "../lib/errors.js";
import type { AuthService } from "../modules/auth/service.js";

const readMethods = new Set(["GET", "HEAD", "OPTIONS"]);

declare module "express-serve-static-core" {
  interface Request {
    user?: { id: string; email: string };
  }
}

export function requireAuth(service: AuthService): RequestHandler {
  return async (req, res, next) => {
    const header = req.header("authorization");

    if (header === undefined || !header.startsWith("Bearer ")) {
      next(new HttpError(401, "Unauthorized"));
      return;
    }

    const token = header.slice("Bearer ".length).trim();
    const userId = token.length === 0 ? undefined : await service.verifyAccessToken(token);

    if (userId === undefined) {
      next(new HttpError(401, "Unauthorized"));
      return;
    }

    const user = await service.loadUserById(userId);

    if (user === undefined) {
      next(new HttpError(401, "Unauthorized"));
      return;
    }

    req.user = user;

    const isWriteRequest = !readMethods.has(req.method);
    if (isWriteRequest) {
      const originalEnd = res.end.bind(res);
      let recorded = false;
      res.end = ((...args: unknown[]) => {
        if (!recorded && res.statusCode < 400) {
          recorded = true;
          void markWrite(user.id).finally(() => {
            (originalEnd as (...inner: unknown[]) => unknown)(...args);
          });
          return res;
        }
        return (originalEnd as (...inner: unknown[]) => unknown)(...args);
      }) as typeof res.end;
      runWithReadRouting(true, next);
      return;
    }

    const forcePrimary = await isRecentWrite(user.id);
    runWithReadRouting(forcePrimary, next);
  };
}
