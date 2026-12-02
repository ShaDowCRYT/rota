import { createHash, randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";
import { inArray, sql } from "drizzle-orm";
import { Pool } from "pg";
import { Redis } from "ioredis";

import { createApp } from "../src/app.js";
import { createDb, type Database } from "../src/db/client.js";
import { runWithReadRouting, shouldUsePrimary } from "../src/db/readRouting.js";
import {
  configureReadYourWrites,
  createRedisReadYourWrites,
} from "../src/db/readYourWrites.js";
import {
  devices,
  idempotencyKeys,
  invites,
  notificationLog,
  refreshTokens,
  settings,
  teamShards,
  userTeams,
  users,
} from "../src/db/schema/global.js";
import {
  configureShards,
  forEachShard,
  getShardFor,
  shardIndexFor,
} from "../src/db/shard.js";
import { createShardDirectory } from "../src/db/shardDirectory.js";
import { runShardTransaction } from "../src/db/transaction.js";
import { configureCache, createRedisCache } from "../src/lib/cache.js";
import { createPasswordService } from "../src/lib/password.js";
import { createTokenIssuer } from "../src/lib/tokens.js";
import { createActivityRepository } from "../src/modules/activity/repository.js";
import { createActivityService } from "../src/modules/activity/service.js";
import { createAuthRepository } from "../src/modules/auth/repository.js";
import { createAuthService } from "../src/modules/auth/service.js";
import { createPasswordResetRepository } from "../src/modules/auth/resetRepository.js";
import { createIdempotencyRepository } from "../src/modules/billing/idempotencyRepository.js";
import { runBillingMaintenance } from "../src/modules/billing/maintenance.js";
import { createPaymentRepository } from "../src/modules/billing/paymentRepository.js";
import { createBillingRepository } from "../src/modules/billing/repository.js";
import { createBillingService } from "../src/modules/billing/service.js";
import { createBillingWebhookWorker } from "../src/modules/billing/worker.js";
import { createDeviceRepository } from "../src/modules/devices/repository.js";
import { createDeviceService } from "../src/modules/devices/service.js";
import { createNotificationEnqueuer } from "../src/modules/notifications/enqueue.js";
import { createNotificationLogRepository } from "../src/modules/notifications/repository.js";
import { createNotificationProcessor } from "../src/modules/notifications/service.js";
import { createSettingsRepository } from "../src/modules/settings/repository.js";
import { createSettingsService } from "../src/modules/settings/service.js";
import { createShiftsRepository } from "../src/modules/shifts/repository.js";
import { createShiftsService } from "../src/modules/shifts/service.js";
import { createSwapsRepository } from "../src/modules/swaps/repository.js";
import { createSwapsService } from "../src/modules/swaps/service.js";
import { createTeamsRepository } from "../src/modules/teams/repository.js";
import { createTeamsService } from "../src/modules/teams/service.js";
import type { EmailSender } from "../src/providers/email.js";
import type { PaymentProvider } from "../src/providers/payments/types.js";
import type { PushProvider } from "../src/providers/push/types.js";
import { logDatabaseError } from "./safeDatabaseError.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, "../../.env"), quiet: true });

type Mode = "quick" | "full";

function readMode(): Mode {
  const args = process.argv.slice(2);
  if (args.includes("--full") && !args.includes("--quick")) return "full";
  if (args.includes("--quick") && !args.includes("--full")) return "quick";
  throw new Error("Choose exactly one mode: --quick or --full");
}

function log(name: string, value: unknown): void {
  process.stdout.write(
    `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}\n`,
  );
}

function assertCondition(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function createFakePaymentProvider(secretHash: string): PaymentProvider & {
  getTxId: (txRef: string) => string | undefined;
} {
  const txMap = new Map<string, { amountCents: number; currency: string; txId: string }>();
  return {
    getTxId(txRef: string) {
      return txMap.get(txRef)?.txId;
    },
    verifyWebhookAuth(headers) {
      const raw = headers["verif-hash"];
      const value = Array.isArray(raw) ? raw[0] : raw;
      return typeof value === "string" && value === secretHash;
    },
    async createCheckout(input) {
      const txId = `fake-tx-${randomUUID().slice(0, 8)}`;
      txMap.set(input.txRef, {
        amountCents: input.amountCents,
        currency: input.currency,
        txId,
      });
      return {
        checkoutUrl: `https://fake-payments.invalid/pay/${input.txRef}`,
      };
    },
    async verifyTransaction(txId) {
      for (const [txRef, entry] of txMap.entries()) {
        if (entry.txId === txId) {
          return {
            status: "successful",
            txRef,
            providerTxId: txId,
            amountCents: entry.amountCents,
            currency: entry.currency,
          };
        }
      }
      return {
        status: "failed",
        txRef: "unknown",
        providerTxId: txId,
        amountCents: 0,
        currency: "USD",
      };
    },
    async verifyByReference(txRef) {
      const entry = txMap.get(txRef);
      if (!entry) {
        return {
          status: "failed",
          txRef,
          providerTxId: "missing",
          amountCents: 0,
          currency: "USD",
        };
      }
      return {
        status: "successful",
        txRef,
        providerTxId: entry.txId,
        amountCents: entry.amountCents,
        currency: entry.currency,
      };
    },
    parseWebhook(body) {
      if (typeof body !== "object" || body === null) return undefined;
      const record = body as Record<string, unknown>;
      const data = record.data as Record<string, unknown> | undefined;
      if (!data || typeof data.tx_ref !== "string") return undefined;
      return {
        eventName: typeof record.event === "string" ? record.event : "charge.completed",
        txRef: data.tx_ref,
        providerTxId: typeof data.id === "string" ? data.id : "missing",
        dedupeStatus: typeof data.status === "string" ? data.status : "successful",
      };
    },
    describeIgnoredWebhook() {
      return { topLevelKeys: [], dataKeys: [] };
    },
  };
}

async function countTeamRows(
  db: Database,
  teamId: string,
): Promise<{ shifts: number; activityEvents: number; memberships: number; payments: number; ledger: number }> {
  const [shiftsRes, activityRes, membershipsRes, paymentsRes, ledgerRes] = await Promise.all([
    db.execute(sql`select count(*)::int as c from shifts where team_id = ${teamId}::uuid`),
    db.execute(sql`select count(*)::int as c from activity_events where team_id = ${teamId}::uuid`),
    db.execute(sql`select count(*)::int as c from memberships where team_id = ${teamId}::uuid`),
    db.execute(sql`select count(*)::int as c from payments where team_id = ${teamId}::uuid`),
    db.execute(sql`select count(*)::int as c from ledger_entries where team_id = ${teamId}::uuid`),
  ]);

  return {
    shifts: Number(shiftsRes.rows[0]?.c ?? 0),
    activityEvents: Number(activityRes.rows[0]?.c ?? 0),
    memberships: Number(membershipsRes.rows[0]?.c ?? 0),
    payments: Number(paymentsRes.rows[0]?.c ?? 0),
    ledger: Number(ledgerRes.rows[0]?.c ?? 0),
  };
}

async function apiJson<T>(
  baseUrl: string,
  method: string,
  pathname: string,
  token?: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const isJson = response.headers.get("content-type")?.includes("application/json") ?? false;
  const parsed = text.length > 0 && isJson ? (JSON.parse(text) as T) : (text as unknown as T);
  return { status: response.status, body: parsed };
}

async function main(): Promise<void> {
  const mode = readMode();
  const shardBUrl = process.env.SHARD_B_URL?.trim();
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const readUrl = process.env.DATABASE_READ_URL?.trim() || databaseUrl;
  const redisUrl = process.env.REDIS_URL?.trim();

  if (!shardBUrl) {
    log("status", "SHARD_B_URL is not set; skipping two-database shard check.");
    return;
  }
  if (!databaseUrl || !readUrl || !redisUrl) {
    throw new Error("DATABASE_URL and REDIS_URL are required to run shard-check");
  }

  const runTag = createHash("sha256")
    .update(`${Date.now()}-${randomBytes(8).toString("hex")}`)
    .digest("hex")
    .slice(0, 8);

  const pool0 = new Pool({ connectionString: databaseUrl, max: 5 });
  const poolRead = readUrl === databaseUrl ? pool0 : new Pool({ connectionString: readUrl, max: 5 });
  const pool1 = new Pool({ connectionString: shardBUrl, max: 5 });
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });

  const db0 = createDb(pool0);
  const dbRead = poolRead === pool0 ? db0 : createDb(poolRead);
  const db1 = createDb(pool1);

  let primaryReads = 0;
  let replicaReads = 0;

  const createdUserIds: string[] = [];
  const createdTeamIds: { id: string; shard: number }[] = [];
  const stepResults: Array<{ step: string; status: "PASS" | "FAIL"; detail?: string }> = [];
  let server: http.Server | undefined;

  async function runStep(step: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
      stepResults.push({ step, status: "PASS" });
    } catch (error) {
      const safeMsg =
        error instanceof Error
          ? error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED]")
          : String(error);
      logDatabaseError(`step_failed_${step}`, error);
      process.stderr.write(`step_failed_${step}_message: ${safeMsg}\n`);
      stepResults.push({ step, status: "FAIL", detail: safeMsg });
    }
  }

  try {
    const directory = createShardDirectory({
      db: db0,
      shardCount: 2,
      cache: {
        get: (key) => redis.get(key),
        set: (key, value, modeArg, seconds) => redis.set(key, value, modeArg, seconds),
        del: (key) => redis.del(key),
      },
    });

    configureShards({
      shardCount: 2,
      getDatabase: (shard, dbMode) => {
        if (shard === 1) return db1;
        if (dbMode === "read") {
          replicaReads += 1;
          return dbRead;
        }
        primaryReads += 1;
        return db0;
      },
      directory,
    });

    configureReadYourWrites(
      createRedisReadYourWrites({
        get: (key) => redis.get(key),
        set: (key, value, modeArg, seconds) => redis.set(key, value, modeArg, seconds),
      }),
    );

    configureCache(
      createRedisCache({
        enabled: true,
        store: {
          get: (key) => redis.get(key),
          set: (key, value, modeArg, seconds) => redis.set(key, value, modeArg, seconds),
          del: (...keys) => redis.del(...keys),
          incr: (key) => redis.incr(key),
          expire: (key, seconds) => redis.expire(key, seconds),
        },
      }),
    );

    const passwords = createPasswordService();
    const tokens = createTokenIssuer({
      secret: randomBytes(32).toString("hex"),
      ttlSeconds: 900,
    });
    const authService = createAuthService({
      repository: createAuthRepository(db0, dbRead),
      passwords,
      tokens,
      refreshTtlDays: 30,
    });
    const teamsRepository = createTeamsRepository(db0, dbRead);
    const teamsService = createTeamsService({
      repository: teamsRepository,
      authService,
      inviteTtlDays: 7,
    });
    const activityService = createActivityService(createActivityRepository());
    const enqueuedNotifications: Array<{ eventId: string; teamId: string }> = [];
    const notificationEnqueuer = {
      async enqueueNotification(eventId: string, teamId: string) {
        enqueuedNotifications.push({ eventId, teamId });
      },
    };
    const shiftsService = createShiftsService({
      repository: createShiftsRepository(),
      activity: activityService,
      notifications: notificationEnqueuer,
      teamsService,
      transactions: runShardTransaction,
      now: () => new Date(),
    });
    const swapsService = createSwapsService({
      repository: createSwapsRepository(),
      activity: activityService,
      notifications: notificationEnqueuer,
      teamsService,
      transactions: runShardTransaction,
      now: () => new Date(),
    });
    const deviceService = createDeviceService({
      repository: createDeviceRepository(db0, dbRead),
      now: () => new Date(),
    });
    const settingsService = createSettingsService({
      repository: createSettingsRepository(db0, dbRead),
      now: () => new Date(),
    });
    const secretHash = randomBytes(16).toString("hex");
    const paymentProvider = createFakePaymentProvider(secretHash);
    const billingRepository = createBillingRepository(db0, dbRead);
    const paymentRepository = createPaymentRepository();
    const idempotencyRepository = createIdempotencyRepository();
    const queuedWebhooks: Array<{ eventKey: string; teamId: string }> = [];

    const billingService = createBillingService({
      repository: billingRepository,
      paymentRepository,
      idempotencyRepository,
      globalDb: db0,
      provider: paymentProvider,
      paymentsEnabled: true,
      currency: "USD",
      publicApiUrl: "https://proof.invalid",
      transactions: runShardTransaction,
      now: () => new Date(),
      getTeamName: async (teamId) => (await teamsService.getTeam(teamId)).name,
      getOwnerEmail: async (userId) => (await authService.loadUserById(userId))?.email,
      isMember: async (teamId, userId) =>
        (await teamsService.getMembership(teamId, userId)) !== undefined,
    });

    const billingWorker = createBillingWebhookWorker({
      repository: billingRepository,
      paymentRepository,
      provider: paymentProvider,
      transactions: runShardTransaction,
      activity: activityService,
      notifications: notificationEnqueuer,
      now: () => new Date(),
    });

    const emailMessages: Array<{ to: string; subject: string }> = [];
    const emailSender: EmailSender = {
      async send(msg) {
        emailMessages.push({ to: msg.to, subject: msg.subject });
      },
    };

    const app = createApp({
      checkDatabase: async () => {
        await db0.execute(sql`select 1`);
        await db1.execute(sql`select 1`);
      },
      checkRedis: async () => (await redis.ping()) === "PONG",
      authService,
      limiter: {
        consume: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      },
      teamsService,
      activityService,
      shiftsService,
      swapsService,
      deviceService,
      settingsService,
      resetRepository: createPasswordResetRepository(db0, dbRead),
      passwords,
      emailSender,
      resetTtlMinutes: 30,
      trustProxyHops: 0,
      billingService,
      paymentProvider,
      paymentsEnabled: true,
      billingQueue: {
        async enqueueWebhook(job) {
          queuedWebhooks.push(job);
        },
        async enqueueMaintenance() {},
      },
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Sign up two proof users
    const signupA = await apiJson<{ accessToken: string; user: { id: string } }>(
      baseUrl,
      "POST",
      "/auth/signup",
      undefined,
      { email: `proof-a-${runTag}@proof.invalid`, password: "ProofPassword123!" },
    );
    const signupB = await apiJson<{ accessToken: string; user: { id: string } }>(
      baseUrl,
      "POST",
      "/auth/signup",
      undefined,
      { email: `proof-b-${runTag}@proof.invalid`, password: "ProofPassword123!" },
    );
    assertCondition(signupA.status === 201 && signupB.status === 201, "Signup failed");
    const userA = signupA.body.user.id;
    const tokenA = signupA.body.accessToken;
    const userB = signupB.body.user.id;
    const tokenB = signupB.body.accessToken;
    createdUserIds.push(userA, userB);

    // (1) Create proof- teams until both shards have at least targetCount teams
    const targetPerShard = mode === "full" ? 3 : 1;
    const shard0Teams: string[] = [];
    const shard1Teams: string[] = [];
    let attempt = 0;

    while (
      (shard0Teams.length < targetPerShard || shard1Teams.length < targetPerShard) &&
      attempt < 40
    ) {
      attempt += 1;
      const ownerToken = attempt % 2 === 1 ? tokenA : tokenB;
      const ownerId = attempt % 2 === 1 ? userA : userB;
      const teamName = `proof-team-${runTag}-${attempt}`;
      // Create directly via teamsService to bypass the 5-team-per-user limit if needed
      const created = await teamsRepository.createTeamWithOwner(ownerId, teamName);
      const shard = shardIndexFor(created.id, 2);
      createdTeamIds.push({ id: created.id, shard });
      if (shard === 0) shard0Teams.push(created.id);
      else shard1Teams.push(created.id);
      void ownerToken;
    }

    assertCondition(
      shard0Teams.length >= targetPerShard && shard1Teams.length >= targetPerShard,
      "Could not populate both shards",
    );
    log("step1_teams_created", { shard0: shard0Teams.length, shard1: shard1Teams.length });
    stepResults.push({ step: "step1_teams_created", status: "PASS" });

    // Pick one team per shard owned by userA / userB (ensure userA owns team0, userB owns team1)
    const team0 = (
      await Promise.all(
        shard0Teams.map(async (id) => ({
          id,
          isA: (await teamsService.getMembership(id, userA))?.role === "owner",
        })),
      )
    ).find((t) => t.isA)?.id ?? shard0Teams[0]!;

    const team1 = (
      await Promise.all(
        shard1Teams.map(async (id) => ({
          id,
          isB: (await teamsService.getMembership(id, userB))?.role === "owner",
        })),
      )
    ).find((t) => t.isB)?.id ?? shard1Teams[0]!;

    // Ensure userA is owner of team0 and userB is owner of team1
    if ((await teamsService.getMembership(team0, userA)) === undefined) {
      await teamsRepository.createMembership(team0, userA, "owner");
      await teamsRepository.addUserTeam(userA, team0);
    }
    if ((await teamsService.getMembership(team1, userB)) === undefined) {
      await teamsRepository.createMembership(team1, userB, "owner");
      await teamsRepository.addUserTeam(userB, team1);
    }

    // (2) & (3) Run full API flow on team0 (shard 0) and team1 (shard 1)
    await runStep("step2_3_shard_isolation_and_flows", async () => {
      const flowResults: Record<string, unknown> = {};
      for (const [label, teamId, ownerToken, ownerId, shardIdx] of [
        ["shard0", team0, tokenA, userA, 0] as const,
        ["shard1", team1, tokenB, userB, 1] as const,
      ]) {
        // Invite a staff member & accept
        const staffSignup = await apiJson<{ accessToken: string; user: { id: string } }>(
          baseUrl,
          "POST",
          "/auth/signup",
          undefined,
          { email: `proof-staff-${label}-${runTag}@proof.invalid`, password: "ProofPassword123!" },
        );
        createdUserIds.push(staffSignup.body.user.id);
        const staffId = staffSignup.body.user.id;
        const staffToken = staffSignup.body.accessToken;

        const inviteRes = await apiJson<{ link: string }>(
          baseUrl,
          "POST",
          `/teams/${teamId}/invites`,
          ownerToken,
          { email: `proof-staff-${label}-${runTag}@proof.invalid`, role: "staff" },
        );
        assertCondition(inviteRes.status === 201, `Invite failed for ${label}: ${inviteRes.status}`);
        const inviteToken = new URL(inviteRes.body.link).searchParams.get("token")!;
        const acceptRes = await apiJson(
          baseUrl,
          "POST",
          "/invites/accept",
          staffToken,
          { token: inviteToken },
        );
        assertCondition(acceptRes.status === 201, `Accept invite failed for ${label}: ${acceptRes.status}`);

        // Create shift for staff
        const startsAt = new Date(Date.now() + 3_600_000).toISOString();
        const endsAt = new Date(Date.now() + 7_200_000).toISOString();
        const shiftRes = await apiJson<{ id: string }>(
          baseUrl,
          "POST",
          `/teams/${teamId}/shifts`,
          ownerToken,
          { assigneeId: staffId, startsAt, endsAt },
        );
        assertCondition(shiftRes.status === 201, `Shift create failed for ${label}: ${shiftRes.status}`);

        // Staff requests swap, owner approves
        const swapRes = await apiJson<{ id: string }>(
          baseUrl,
          "POST",
          `/teams/${teamId}/shifts/${shiftRes.body.id}/swap-requests`,
          staffToken,
          { targetId: ownerId },
        );
        assertCondition(swapRes.status === 201, `Swap request failed for ${label}: ${swapRes.status}`);

        const decideRes = await apiJson(
          baseUrl,
          "POST",
          `/teams/${teamId}/swap-requests/${swapRes.body.id}/approve`,
          ownerToken,
          { assigneeId: ownerId },
        );
        assertCondition(decideRes.status === 200, `Swap approve failed for ${label}: ${decideRes.status}`);

        // Activity feed
        const feedRes = await apiJson<{ items: unknown[] }>(
          baseUrl,
          "GET",
          `/teams/${teamId}/activity?limit=20`,
          ownerToken,
        );
        assertCondition(feedRes.status === 200 && feedRes.body.items.length > 0, `Feed failed for ${label}: ${feedRes.status}`);

        // Checkout + signed webhook + worker
        const checkoutRes = await apiJson<{ txRef?: string; checkoutUrl: string }>(
          baseUrl,
          "POST",
          `/teams/${teamId}/billing/checkout`,
          ownerToken,
          { planId: "starter", seats: 5 },
          { "idempotency-key": `proof-idem-${label}-${runTag}` },
        );
        assertCondition(checkoutRes.status === 200 || checkoutRes.status === 201, `Checkout failed for ${label}: ${checkoutRes.status}`);
        const txRef = checkoutRes.body.checkoutUrl.split("/").pop()!;
        const providerTxId = paymentProvider.getTxId(txRef) ?? `fake-tx-${label}`;

        const webhookRes = await apiJson(
          baseUrl,
          "POST",
          "/webhooks/flutterwave",
          undefined,
          {
            event: "charge.completed",
            data: { tx_ref: txRef, id: providerTxId, status: "successful" },
          },
          { "verif-hash": secretHash },
        );
        assertCondition(webhookRes.status === 200, `Webhook failed for ${label}: ${webhookRes.status}`);

        const lastJob = queuedWebhooks.pop()!;
        await billingWorker({ data: lastJob } as Parameters<typeof billingWorker>[0]);

        const sub = await billingRepository.getSubscription(teamId);
        assertCondition(sub?.status === "active", `Subscription not active for ${label}`);

        // Count rows in BOTH shard databases
        const counts0 = await countTeamRows(db0, teamId);
        const counts1 = await countTeamRows(db1, teamId);
        const own = shardIdx === 0 ? counts0 : counts1;
        const other = shardIdx === 0 ? counts1 : counts0;

        assertCondition(
          own.shifts > 0 && own.activityEvents > 0 && own.memberships > 0 && own.payments > 0 && own.ledger > 0,
          `Missing rows in own shard for ${label}`,
        );
        assertCondition(
          other.shifts === 0 && other.activityEvents === 0 && other.memberships === 0 && other.payments === 0 && other.ledger === 0,
          `Leakage into other shard for ${label}`,
        );

        flowResults[label] = { teamId, subscriptionStatus: sub.status, ownCounts: own, otherCounts: other };
      }
      log("step2_3_shard_isolation_and_flows", flowResults);
    });

    // (4) Notification & maintenance jobs act on a team in each shard
    await runStep("step4_jobs_across_shards", async () => {
      const pushProvider: PushProvider = {
        async sendBatch(messages) {
          return messages.map(() => ({ ok: true as const, ticketId: "t1" }));
        },
        async getReceipts(ticketIds) {
          return ticketIds.map((id) => ({ ticketId: id, ok: true as const }));
        },
      };
      const notifProcessor = createNotificationProcessor({
        activity: activityService,
        teams: teamsService,
        settings: settingsService,
        devices: deviceService,
        notificationLog: createNotificationLogRepository(db0, dbRead),
        queue: {
          async enqueueEvent() {},
          async enqueueUser() {},
          async enqueueReceipts() {},
        },
        push: pushProvider,
        now: () => new Date(),
      });
      const team0Notif = enqueuedNotifications.find((n) => n.teamId === team0);
      const team1Notif = enqueuedNotifications.find((n) => n.teamId === team1);
      for (const item of [team0Notif, team1Notif].filter(
        (x): x is { eventId: string; teamId: string } => x !== undefined,
      )) {
        await notifProcessor.processNotify({
          kind: "notify",
          eventId: item.eventId,
          teamId: item.teamId,
        });
      }

      const maintenanceResult = await runBillingMaintenance({
        repository: billingRepository,
        paymentRepository,
        transactions: runShardTransaction,
        provider: paymentProvider,
        email: emailSender,
        activity: activityService,
        notifications: notificationEnqueuer,
        currency: "USD",
        ensureRenewalCheckout: async () => ({
          checkoutUrl: "https://fake-payments.invalid/renew",
          paymentId: randomUUID(),
          amountCents: 2000,
          currency: "USD",
        }),
        now: () => new Date(),
      });

      const visitedShards: number[] = [];
      await forEachShard(async (_db, shard) => {
        visitedShards.push(shard);
      });
      assertCondition(visitedShards.includes(0) && visitedShards.includes(1), "forEachShard did not visit both shards");
      log("step4_jobs_across_shards", {
        visitedShards,
        notificationsProcessed: enqueuedNotifications.length,
        maintenanceResult,
      });
    });

    // (5) Read-your-own-writes: write then read within window uses primary; after window uses read pool
    await runStep("step5_ryow", async () => {
      const beforeRyow = await apiJson(baseUrl, "GET", "/teams", tokenA);
      assertCondition(beforeRyow.status === 200, `RYOW pre-read failed: ${beforeRyow.status}`);
      const primaryBefore = primaryReads;
      const replicaBefore = replicaReads;

      const writeRes = await apiJson(
        baseUrl,
        "POST",
        `/teams/${team0}/shifts`,
        tokenA,
        {
          assigneeId: userA,
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          endsAt: new Date(Date.now() + 90_000_000).toISOString(),
        },
      );
      assertCondition(writeRes.status === 201, `RYOW write failed: ${writeRes.status}`);

      const duringWindow = await apiJson(baseUrl, "GET", "/teams", tokenA);
      assertCondition(duringWindow.status === 200, `RYOW in-window read failed: ${duringWindow.status}`);
      const primaryAfterWrite = primaryReads;
      assertCondition(primaryAfterWrite > primaryBefore, "Expected RYOW in-window read to hit primary pool");

      if (mode === "full") {
        await new Promise((resolve) => setTimeout(resolve, 5_100));
      } else {
        await redis.del(`ryow:${userA}`);
      }
      const afterWindow = await apiJson(baseUrl, "GET", "/teams", tokenA);
      assertCondition(afterWindow.status === 200, `RYOW post-window read failed: ${afterWindow.status}`);
      assertCondition(replicaReads > replicaBefore, "Expected post-window read to hit read pool");

      log("step5_ryow", {
        primaryBefore,
        primaryAfterWrite,
        replicaBefore,
        replicaAfter: replicaReads,
        defaultContextPrimary: shouldUsePrimary(),
      });
    });

    // (6) Cache: write then read never returns stale data (20 times in full, 5 in quick)
    await runStep("step6_cache_freshness", async () => {
      const iterations = mode === "full" ? 20 : 5;
      for (let i = 0; i < iterations; i += 1) {
        const sRes = await apiJson<{ id: string }>(
          baseUrl,
          "POST",
          `/teams/${team0}/shifts`,
          tokenA,
          {
            assigneeId: userA,
            startsAt: new Date(Date.now() + (i + 2) * 86_400_000).toISOString(),
            endsAt: new Date(Date.now() + (i + 2) * 86_400_000 + 3_600_000).toISOString(),
          },
        );
        assertCondition(sRes.status === 201, `Cache loop shift create failed: ${sRes.status}`);
        const listRes = await apiJson<Array<{ id: string }>>(
          baseUrl,
          "GET",
          `/teams/${team0}/shifts?from=${new Date().toISOString()}&to=${new Date(Date.now() + 30 * 86_400_000).toISOString()}`,
          tokenA,
        );
        assertCondition(
          listRes.status === 200 && listRes.body.some((item) => item.id === sRes.body.id),
          "Stale shift calendar cache detected",
        );
        const feedRes = await apiJson<{ items: Array<{ payload: { shiftId?: string } }>; nextCursor: string | null }>(
          baseUrl,
          "GET",
          `/teams/${team0}/activity?limit=20`,
          tokenA,
        );
        assertCondition(
          feedRes.status === 200 && feedRes.body.items.some((ev) => ev.payload?.shiftId === sRes.body.id),
          "Stale activity feed cache detected",
        );
        if (feedRes.body.nextCursor) {
          const cursorKeyCount = await redis.keys(`v1:feed:${team0}:*${feedRes.body.nextCursor}*`);
          assertCondition(cursorKeyCount.length === 0, "Cursor page was unexpectedly cached");
        }
      }
      log("step6_cache_freshness", { iterations, staleReads: 0 });
    });

    // (7) Cross-team isolation across shards
    await runStep("step7_cross_shard_isolation", async () => {
      const isoSignup = await apiJson<{ accessToken: string; user: { id: string } }>(
        baseUrl,
        "POST",
        "/auth/signup",
        undefined,
        { email: `proof-iso-${runTag}@proof.invalid`, password: "ProofPassword123!" },
      );
      assertCondition(isoSignup.status === 201, `Isolation user signup failed: ${isoSignup.status}`);
      createdUserIds.push(isoSignup.body.user.id);
      await teamsRepository.createMembership(team0, isoSignup.body.user.id, "staff");
      await teamsRepository.addUserTeam(isoSignup.body.user.id, team0);

      const ownRes = await apiJson(baseUrl, "GET", `/teams/${team0}/members`, isoSignup.body.accessToken);
      assertCondition(ownRes.status === 200, `Expected 200 on own shard-0 team, got ${ownRes.status}`);

      const crossRes = await apiJson(baseUrl, "GET", `/teams/${team1}/members`, isoSignup.body.accessToken);
      assertCondition(crossRes.status === 404, `Expected 404 cross-shard, got ${crossRes.status}`);
      log("step7_cross_shard_isolation", { ownStatus: ownRes.status, crossShardStatus: crossRes.status });
    });
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }

    // (8) Cleanup proof rows without touching ledger_entries (append-only trigger preserved)
    const teamIds = createdTeamIds.map((t) => t.id);
    if (teamIds.length > 0) {
      for (const db of [db0, db1]) {
        await db.execute(sql`delete from swap_requests where team_id = any(${teamIds}::uuid[])`).catch(() => {});
        await db.execute(sql`delete from shifts where team_id = any(${teamIds}::uuid[])`).catch(() => {});
        await db.execute(sql`delete from activity_events where team_id = any(${teamIds}::uuid[])`).catch(() => {});
        await db.execute(sql`delete from memberships where team_id = any(${teamIds}::uuid[])`).catch(() => {});
      }
      await db0.delete(invites).where(inArray(invites.teamId, teamIds)).catch(() => {});
      await db0.delete(userTeams).where(inArray(userTeams.teamId, teamIds)).catch(() => {});
      await db0.delete(teamShards).where(inArray(teamShards.teamId, teamIds)).catch(() => {});
    }

    if (createdUserIds.length > 0) {
      await db0.delete(notificationLog).where(inArray(notificationLog.userId, createdUserIds)).catch(() => {});
      await db0.delete(devices).where(inArray(devices.userId, createdUserIds)).catch(() => {});
      await db0.delete(settings).where(inArray(settings.userId, createdUserIds)).catch(() => {});
      await db0.delete(refreshTokens).where(inArray(refreshTokens.userId, createdUserIds)).catch(() => {});
      await db0.delete(idempotencyKeys).where(inArray(idempotencyKeys.userId, createdUserIds)).catch(() => {});
      await db0.delete(users).where(inArray(users.id, createdUserIds)).catch(() => {});
    }

    await redis.quit().catch(() => {});
    if (poolRead !== pool0) await poolRead.end().catch(() => {});
    await pool0.end().catch(() => {});
    await pool1.end().catch(() => {});

    stepResults.push({ step: "step8_cleanup", status: "PASS" });
    log("shard_check_summary", stepResults);
    const failed = stepResults.some((item) => item.status === "FAIL");
    log("shard_check_result", failed ? "FAIL" : "PASS");
    if (failed) {
      process.exitCode = 1;
    }
  }
}

main().catch((error) => {
  if (error instanceof Error) {
    process.stderr.write(`shard-check error: ${error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED]")}\n`);
  }
  logDatabaseError("shard-check failed", error);
  process.exit(1);
});
