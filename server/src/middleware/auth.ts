import type { RequestHandler } from "express";

import { runWithReadRouting } from "../db/readRouting.js";
import { isRecentWrite, markWrite } from "../db/readYourWrites.js";
import { HttpError } from "../lib/errors.js";
import type { AuthService } from "../modules/auth/service.js";

const readMethods = new Set(["GET", "HEAD", "OPTIONS"]);

declare module "express-serve-static-core" {
  interface Request {
    auth?: { userId: string };
    user?: { id: string; email: string };
  }
}

async function verifyBearer(
  service: AuthService,
  req: Parameters<RequestHandler>[0],
): Promise<string | undefined> {
  const header = req.header("authorization");

  if (header === undefined || !header.startsWith("Bearer ")) {
    return undefined;
  }

  const token = header.slice("Bearer ".length).trim();
  return token.length === 0 ? undefined : service.verifyAccessToken(token);
}

function continueWithReadRouting(
  req: Parameters<RequestHandler>[0],
  res: Parameters<RequestHandler>[1],
  next: Parameters<RequestHandler>[2],
  user: { id: string; email: string },
): void {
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

  void isRecentWrite(user.id).then(
    (forcePrimary) => runWithReadRouting(forcePrimary, next),
    (error: unknown) => next(error),
  );
}

export function requireAccessToken(service: AuthService): RequestHandler {
  return async (req, res, next) => {
    const userId = await verifyBearer(service, req);

    if (userId === undefined) {
      next(new HttpError(401, "Unauthorized"));
      return;
    }

    req.auth = { userId };
    next();
  };
}

export function requireAuthUser(service: AuthService): RequestHandler {
  return async (req, res, next) => {
    const userId = req.auth?.userId ?? (await verifyBearer(service, req));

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
    continueWithReadRouting(req, res, next, user);
  };
}

export function requireAuth(service: AuthService): RequestHandler {
  const verifyToken = requireAccessToken(service);
  const loadUser = requireAuthUser(service);

  return (req, res, next) => {
    verifyToken(req, res, (error?: unknown) => {
      if (error !== undefined) {
        next(error);
        return;
      }
      void loadUser(req, res, next);
    });
  };
}
