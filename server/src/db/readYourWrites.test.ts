import http from "node:http";

import express from "express";
import { describe, expect, it, vi } from "vitest";

import { requireAuth } from "../middleware/auth.js";
import type { AuthService } from "../modules/auth/service.js";
import { shouldUsePrimary } from "./readRouting.js";
import {
  configureReadYourWrites,
  createRedisReadYourWrites,
} from "./readYourWrites.js";

function createClockRedis(now: () => number) {
  const entries = new Map<string, { value: string; expiresAtMs: number }>();
  return {
    async get(key: string) {
      const item = entries.get(key);
      if (item === undefined) {
        return null;
      }
      if (now() >= item.expiresAtMs) {
        entries.delete(key);
        return null;
      }
      return item.value;
    },
    async set(key: string, value: string, _mode: "EX", seconds: number) {
      entries.set(key, {
        value,
        expiresAtMs: now() + seconds * 1000,
      });
      return "OK";
    },
  };
}

async function withServer(
  app: express.Express,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error("Expected numeric server port");
  }
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("read-your-own-writes tracker", () => {
  it("marks a user write for five seconds", async () => {
    const set = vi.fn(async () => "OK");
    const tracker = createRedisReadYourWrites({
      get: async () => null,
      set,
    });

    await tracker.markWrite("user-1");

    expect(set).toHaveBeenCalledWith(
      "ryow:user-1",
      "1",
      "EX",
      5,
    );
  });

  it("reports a recent write within 5 seconds and expires after 5 seconds", async () => {
    let currentMs = 10_000;
    const tracker = createRedisReadYourWrites(createClockRedis(() => currentMs));

    await expect(tracker.isRecentWrite("user-1")).resolves.toBe(false);

    await tracker.markWrite("user-1");
    await expect(tracker.isRecentWrite("user-1")).resolves.toBe(true);

    currentMs += 4_999;
    await expect(tracker.isRecentWrite("user-1")).resolves.toBe(true);

    currentMs += 1;
    await expect(tracker.isRecentWrite("user-1")).resolves.toBe(false);
  });

  it("falls back to the primary when the Redis check fails", async () => {
    const tracker = createRedisReadYourWrites({
      get: async () => {
        throw new Error("redis down");
      },
      set: async () => "OK",
    });

    await expect(tracker.isRecentWrite("user-1")).resolves.toBe(true);
  });

  it("routes GET to primary within 5s of a successful write and to read pool after 5s", async () => {
    let currentMs = 50_000;
    configureReadYourWrites(
      createRedisReadYourWrites(createClockRedis(() => currentMs)),
    );

    const authService = {
      verifyAccessToken: async () => "user-ryow",
      loadUserById: async () => ({ id: "user-ryow", email: "ryow@example.com" }),
    } as unknown as AuthService;

    const app = express();
    app.use(requireAuth(authService));
    app.post("/write", (_req, res) => {
      res.status(201).json({ primary: shouldUsePrimary() });
    });
    app.post("/fail", (_req, res) => {
      res.status(400).json({ ok: false });
    });
    app.get("/read", (_req, res) => {
      res.status(200).json({ primary: shouldUsePrimary() });
    });

    await withServer(app, async (baseUrl) => {
      const headers = { Authorization: "Bearer token" };

      const before = await fetch(`${baseUrl}/read`, { headers });
      expect(await before.json()).toEqual({ primary: false });

      const failRes = await fetch(`${baseUrl}/fail`, { method: "POST", headers });
      expect(failRes.status).toBe(400);
      const afterFail = await fetch(`${baseUrl}/read`, { headers });
      expect(await afterFail.json()).toEqual({ primary: false });

      const writeRes = await fetch(`${baseUrl}/write`, { method: "POST", headers });
      expect(writeRes.status).toBe(201);
      expect(await writeRes.json()).toEqual({ primary: true });

      currentMs += 2_000;
      const withinWindow = await fetch(`${baseUrl}/read`, { headers });
      expect(await withinWindow.json()).toEqual({ primary: true });

      currentMs += 3_000;
      const afterWindow = await fetch(`${baseUrl}/read`, { headers });
      expect(await afterWindow.json()).toEqual({ primary: false });
    });
  });
});
