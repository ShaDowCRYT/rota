import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";
import { inArray, sql } from "drizzle-orm";
import { Pool } from "pg";
import { Redis } from "ioredis";

import { createDb } from "../src/db/client.js";
import {
  configureShards,
  getAllShards,
  getShardFor,
} from "../src/db/shard.js";
import { runShardTransaction } from "../src/db/transaction.js";
import {
  devices,
  notificationLog,
  settings,
  userTeams,
  users,
} from "../src/db/schema/global.js";
import { createAuthRepository } from "../src/modules/auth/repository.js";
import { createAuthService } from "../src/modules/auth/service.js";
import { createActivityRepository } from "../src/modules/activity/repository.js";
import { createActivityService } from "../src/modules/activity/service.js";
import { createDeviceRepository } from "../src/modules/devices/repository.js";
import { createDeviceService } from "../src/modules/devices/service.js";
import { createNotificationLogRepository } from "../src/modules/notifications/repository.js";
import { createNotificationProcessor } from "../src/modules/notifications/service.js";
import type { ReceiptsJobData } from "../src/modules/notifications/types.js";
import { createSettingsRepository } from "../src/modules/settings/repository.js";
import { createSettingsService } from "../src/modules/settings/service.js";
import { createTeamsRepository } from "../src/modules/teams/repository.js";
import { createTeamsService } from "../src/modules/teams/service.js";
import { createPasswordService } from "../src/lib/password.js";
import { createTokenIssuer } from "../src/lib/tokens.js";
import {
  createPushQueue,
  createPushWorker,
  type PushWorkerRuntime,
} from "../src/jobs/pushQueue.js";
import {
  createFakePushQueue,
  createPushQueueAdapter,
} from "../src/jobs/pushQueueAdapter.js";
import { DEVICE_NOT_REGISTERED } from "../src/providers/push/types.js";
import type {
  PushProvider,
  PushTicketResult,
} from "../src/providers/push/types.js";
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
  process.stdout.write(`${name}: ${typeof value === "string" ? value : JSON.stringify(value)}\n`);
}

function proofId(label: string): string {
  const digest = createHash("sha256").update(`${runTag}:${label}`).digest("hex");
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function expoToken(label: string): string {
  return `ExpoPushToken[${label.replace(/[^A-Za-z0-9_-]/g, "")}]`;
}

function waitForCompletions(
  worker: PushWorkerRuntime["worker"],
  expected: number,
): Promise<void> {
  if (expected === 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    let completed = 0;
    let settled = false;

    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.off("completed", onCompleted);
      worker.off("failed", onFailed);
      if (error === undefined) resolve();
      else reject(error);
    };

    const onCompleted = (): void => {
      completed += 1;
      if (completed >= expected) finish();
    };
    const onFailed = (job: { id?: string } | undefined): void => {
      finish(new Error(`push job failed: ${job?.id ?? "unknown"}`));
    };
    const timer = setTimeout(() => {
      finish(new Error(`push worker timeout: ${completed}/${expected}`));
    }, 120_000);

    worker.on("completed", onCompleted);
    worker.on("failed", onFailed);
  });
}

const mode = readMode();
const teamCount = mode === "full" ? 10 : 1;
const eventsPerTeam = mode === "full" ? 5 : 1;
const runTag = randomBytes(6).toString("hex");
const proofQueueName = `push-proof-${runTag}`;
const now = new Date("2026-01-15T12:30:00.000Z");
const quietEnd = now.getTime() + 3 * 60 * 1_000;
let currentStep = "startup";

const databaseUrl = process.env.DATABASE_URL?.trim();
const redisUrl = process.env.REDIS_URL?.trim();
if (!databaseUrl || !redisUrl) throw new Error("missing env");

const pool = new Pool({
  connectionString: databaseUrl,
  max: mode === "full" ? 8 : 4,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 60_000,
});
pool.on("error", () => {});
const db = createDb(pool);
configureShards([db]);

const redis = new Redis(redisUrl, {
  maxRetriesPerRequest: 2,
  lazyConnect: true,
  enableReadyCheck: false,
  connectTimeout: 10_000,
  retryStrategy: (times) => (times > 2 ? null : Math.min(times * 200, 2_000)),
});
redis.on("error", () => {});

let pushRuntime: ReturnType<typeof createPushQueue> | undefined;
let pushWorker: ReturnType<typeof createPushWorker> | undefined;

function safeMessage(error: unknown): string {
  const record =
    typeof error === "object" && error !== null
      ? (error as { message?: unknown; name?: unknown })
      : {};
  let message = typeof record.message === "string" ? record.message : "unknown error";
  message = message.split(databaseUrl).join("[REDACTED]");
  message = message.split(redisUrl).join("[REDACTED]");
  return `${typeof record.name === "string" ? record.name : "Error"}: ${message}`;
}

interface ProofContext {
  teamId: string;
  ownerId: string;
  staffId: string;
  teamName: string;
}

async function main(): Promise<void> {
  currentStep = "redis_connect";
  await redis.connect();
  const redisOk = await redis.ping();
  log("redis_ok", redisOk === "PONG");

  const authService = createAuthService({
    repository: createAuthRepository(db),
    passwords: createPasswordService(),
    tokens: createTokenIssuer({
      secret: `proof-${runTag}`,
      ttlSeconds: 900,
    }),
    refreshTtlDays: 30,
  });
  const teams = createTeamsService({
    repository: createTeamsRepository(db),
    authService,
    inviteTtlDays: 7,
  });
  const activity = createActivityService(createActivityRepository());
  const deviceService = createDeviceService({
    repository: createDeviceRepository(db),
    now: () => now,
  });
  const settingsService = createSettingsService({
    repository: createSettingsRepository(db),
    now: () => now,
  });

  let sentMessages = 0;
  let sendBatches = 0;
  const sentUrls: string[] = [];
  let ticketSequence = 0;
  let invalidSendIndex: number | undefined;
  const provider: PushProvider = {
    async send(messages) {
      sendBatches += 1;
      sentMessages += messages.length;
      const first = messages[0];
      if (first !== undefined) sentUrls.push(String(first.data.url ?? ""));

      return messages.map((_message, index): PushTicketResult => {
        if (index === invalidSendIndex) {
          invalidSendIndex = undefined;
          return {
            index,
            status: "error",
            error: DEVICE_NOT_REGISTERED,
          };
        }
        ticketSequence += 1;
        return { index, status: "ok", ticketId: `ticket-${ticketSequence}` };
      });
    },
    async getReceipts(ticketIds) {
      return Object.fromEntries(
        ticketIds.map((ticketId) => [ticketId, { status: "ok" as const }]),
      );
    },
  };

  pushRuntime = createPushQueue({ redisUrl, queueName: proofQueueName });
  const queue = createPushQueueAdapter(pushRuntime);
  const processor = createNotificationProcessor({
    activity,
    teams,
    settings: settingsService,
    devices: deviceService,
    notificationLog: createNotificationLogRepository(db),
    queue,
    push: provider,
    now: () => now,
  });
  pushWorker = createPushWorker(
    { redisUrl, queueName: proofQueueName },
    async (job) => {
      if (job.data.kind === "notify") {
        await processor.processNotify(job.data);
      } else if (job.data.kind === "notify-user") {
        await processor.processNotifyUser(job.data);
      } else {
        await processor.processReceipts(job.data);
      }
    },
  );
  if (pushWorker === undefined) throw new Error("push worker missing");

  const contexts: ProofContext[] = [];

  async function createContext(index: number): Promise<ProofContext> {
    const label = `${runTag}-${index}`;
    const teamId = proofId(`team:${label}`);
    const ownerId = proofId(`owner:${label}`);
    const staffId = proofId(`staff:${label}`);
    const teamName = `proof-push-${label}`;
    const shard = await getShardFor(teamId);

    await db.insert(users).values([
      { id: ownerId, email: `${runTag}.owner-${index}@pushproof.invalid`, passwordHash: "x" },
      { id: staffId, email: `${runTag}.staff-${index}@pushproof.invalid`, passwordHash: "x" },
    ]);
    await db.insert(userTeams).values([
      { userId: ownerId, teamId },
      { userId: staffId, teamId },
    ]);
    await shard.execute(
      sql`insert into teams (id, name, owner_id) values (${teamId}::uuid, ${teamName}, ${ownerId}::uuid)`,
    );
    await shard.execute(
      sql`insert into memberships (team_id, user_id, role) values (${teamId}::uuid, ${ownerId}::uuid, 'owner')`,
    );
    await shard.execute(
      sql`insert into memberships (team_id, user_id, role) values (${teamId}::uuid, ${staffId}::uuid, 'staff')`,
    );

    await deviceService.register(staffId, {
      expoPushToken: expoToken(`${runTag}-${index}-a`),
      platform: "android",
      deviceName: "Proof phone A",
    });
    await deviceService.register(staffId, {
      expoPushToken: expoToken(`${runTag}-${index}-b`),
      platform: "android",
      deviceName: "Proof phone B",
    });
    await settingsService.patch(staffId, {
      timeZone: "UTC",
      quietEnabled: false,
      notifTypes: { shift_changes: true, swaps: true, billing: true },
    });

    return { teamId, ownerId, staffId, teamName };
  }

  async function recordEvent(
    context: ProofContext,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<string> {
    return runShardTransaction(context.teamId, (executor) =>
      activity.record(executor, {
        teamId: context.teamId,
        type,
        actorId: context.ownerId,
        payload,
      }),
    );
  }

  currentStep = "proof_setup";
  for (let index = 0; index < teamCount; index += 1) {
    contexts.push(await createContext(index));
  }

  currentStep = "real_queue_sends";
  const worker = pushWorker;
  if (worker === undefined) throw new Error("push worker missing");
  const completion = waitForCompletions(worker.worker, teamCount * eventsPerTeam);
  for (const context of contexts) {
    for (let index = 0; index < eventsPerTeam; index += 1) {
      const eventId = await recordEvent(context, "shift_created", {
        assigneeId: context.staffId,
        index,
      });
      await queue.enqueueEvent({
        kind: "notify",
        eventId,
        teamId: context.teamId,
      });
    }
  }
  await completion;

  currentStep = "swap_deep_link_check";
  for (const context of contexts) {
    const eventId = await recordEvent(context, "swap_approved", {
      requesterId: context.staffId,
      assigneeId: context.ownerId,
    });
    await processor.processNotify({
      kind: "notify",
      eventId,
      teamId: context.teamId,
    });
  }

  currentStep = "dedupe_check";
  const beforeDuplicate = sentMessages;
  const firstContext = contexts[0];
  if (firstContext === undefined) throw new Error("missing proof team");
  const duplicateEventId = await recordEvent(firstContext, "shift_updated", {
    assigneeId: firstContext.staffId,
  });
  await processor.processNotify({
    kind: "notify",
    eventId: duplicateEventId,
    teamId: firstContext.teamId,
  });
  const duplicateFirstSends = sentMessages - beforeDuplicate;
  const afterDuplicateFirst = sentMessages;
  await processor.processNotify({
    kind: "notify",
    eventId: duplicateEventId,
    teamId: firstContext.teamId,
  });
  const duplicateSecondSends = sentMessages - afterDuplicateFirst;

  currentStep = "muted_group_check";
  const beforeMuted = sentMessages;
  for (const context of contexts) {
    await settingsService.patch(context.staffId, {
      notifTypes: { swaps: false },
    });
    const eventId = await recordEvent(context, "swap_approved", {
      requesterId: context.staffId,
      assigneeId: context.ownerId,
    });
    await processor.processNotify({
      kind: "notify",
      eventId,
      teamId: context.teamId,
    });
  }
  const mutedExtraSends = sentMessages - beforeMuted;

  currentStep = "quiet_hours_check";
  const beforeQuiet = sentMessages;
  const quietQueue = createFakePushQueue();
  const quietProcessor = createNotificationProcessor({
    activity,
    teams,
    settings: settingsService,
    devices: deviceService,
    notificationLog: createNotificationLogRepository(db),
    queue: quietQueue,
    push: provider,
    now: () => now,
  });
  for (const context of contexts) {
    await settingsService.patch(context.staffId, {
      quietEnabled: true,
      quietStartMin: 12 * 60 + 28,
      quietEndMin: 12 * 60 + 32,
      timeZone: "UTC",
      notifTypes: { shift_changes: true },
    });
    const eventId = await recordEvent(context, "shift_created", {
      assigneeId: context.staffId,
    });
    await quietProcessor.processNotify({
      kind: "notify",
      eventId,
      teamId: context.teamId,
    });
  }
  const quietExtraSends = sentMessages - beforeQuiet;
  const quietJobs = quietQueue.jobs.filter((job) => job.name === "notify-user");
  const lateProcessor = createNotificationProcessor({
    activity,
    teams,
    settings: settingsService,
    devices: deviceService,
    notificationLog: createNotificationLogRepository(db),
    queue: quietQueue,
    push: provider,
    now: () => new Date(quietEnd),
  });
  for (const job of quietJobs) {
    if (job.data.kind !== "notify-user") continue;
    await lateProcessor.processNotifyUser(job.data);
  }

  currentStep = "invalid_token_check";
  for (const context of contexts) {
    await settingsService.patch(context.staffId, {
      quietEnabled: false,
      notifTypes: { shift_changes: true },
    });
  }
  const devicesBeforeInvalid = await db
    .select({ id: devices.id })
    .from(devices)
    .where(
      inArray(
        devices.userId,
        contexts.map((context) => context.staffId),
      ),
    );
  for (const context of contexts) {
    invalidSendIndex = 0;
    const eventId = await recordEvent(context, "shift_updated", {
      assigneeId: context.staffId,
    });
    await processor.processNotify({
      kind: "notify",
      eventId,
      teamId: context.teamId,
    });
  }
  const devicesAfterSend = await db
    .select({ id: devices.id })
    .from(devices)
    .where(
      inArray(
        devices.userId,
        contexts.map((context) => context.staffId),
      ),
    );

  currentStep = "invalid_receipt_check";
  const delayedAfterSend = await pushRuntime.queue.getJobs(["delayed"]);
  const receiptJobs = delayedAfterSend.filter((job) => job.name === "receipts");
  for (const job of receiptJobs) {
    if (job.data.kind !== "receipts") continue;
    const data: ReceiptsJobData = job.data;
    const firstTicket = data.ticketIds[0];
    if (firstTicket !== undefined) {
      provider.getReceipts = async () => ({
        [firstTicket]: { status: "error", error: DEVICE_NOT_REGISTERED },
      });
    }
    await processor.processReceipts(data);
    await job.remove();
  }
  const devicesAfterReceipt = await db
    .select({ id: devices.id })
    .from(devices)
    .where(
      inArray(
        devices.userId,
        contexts.map((context) => context.staffId),
      ),
    );

  currentStep = "database_proof_check";
  const deviceRows = await db
    .select({ id: devices.id })
    .from(devices)
    .where(
      inArray(
        devices.userId,
        contexts.map((context) => context.staffId),
      ),
    );
  const deviceRowsAfterSetup = teamCount * 2;
  const settingRows = await db
    .select({ userId: settings.userId })
    .from(settings)
    .where(
      inArray(
        settings.userId,
        contexts.map((context) => context.staffId),
      ),
    );
  const logRows = await db
    .select({ eventId: notificationLog.eventId })
    .from(notificationLog)
    .where(
      inArray(
        notificationLog.userId,
        contexts.map((context) => context.staffId),
      ),
    );
  const expectedLogs = teamCount * eventsPerTeam + 1 + teamCount * 3;
  const hasScheduleLink = sentUrls.some((url) => url.includes("/schedule"));
  const hasSwapLink = sentUrls.some((url) => url.includes("/swaps"));

  log("mode", mode);
  log("teams_checked", teamCount);
  log("redis_ok", redisOk === "PONG");
  log("devices_registered", deviceRowsAfterSetup);
  log("devices_removed_by_send", devicesBeforeInvalid.length - devicesAfterSend.length);
  log("devices_removed_by_receipt", devicesAfterSend.length - devicesAfterReceipt.length);
  log("devices_remaining_after_receipt", deviceRows.length);
  log("settings_rows", settingRows.length);
  log("notification_log_rows", logRows.length);
  log("expected_notification_log_rows", expectedLogs);
  log("push_messages_sent", sentMessages);
  log("push_batches_sent", sendBatches);
  log("duplicate_first_sends", duplicateFirstSends);
  log("duplicate_second_sends", duplicateSecondSends);
  log("muted_group_sends", mutedExtraSends);
  log("quiet_hours_sends", quietExtraSends);
  log("quiet_delayed_jobs", quietJobs.length);
  log("receipt_jobs_checked", receiptJobs.length);
  log("schedule_deep_link_seen", hasScheduleLink);
  log("swap_deep_link_seen", hasSwapLink);

  currentStep = "cleanup_queue";
  const workerToClose = pushWorker;
  pushWorker = undefined;
  if (workerToClose !== undefined) await workerToClose.close();
  const runtimeToClose = pushRuntime;
  pushRuntime = undefined;
  if (runtimeToClose !== undefined) {
    await runtimeToClose.queue.obliterate({ force: true });
    await runtimeToClose.close();
  }
  await redis.quit();

  currentStep = "cleanup_database";
  for (const shard of getAllShards()) {
    await shard.execute(
      sql`delete from activity_events where team_id in (select id from teams where name like 'proof-push-%')`,
    );
    await shard.execute(
      sql`delete from memberships where team_id in (select id from teams where name like 'proof-push-%')`,
    );
    await shard.execute(sql`delete from teams where name like 'proof-push-%'`);
  }
  await db.execute(
    sql`delete from notification_log where user_id in (select id from users where email like '%@pushproof.invalid')`,
  );
  await db.execute(
    sql`delete from devices where user_id in (select id from users where email like '%@pushproof.invalid')`,
  );
  await db.execute(
    sql`delete from settings where user_id in (select id from users where email like '%@pushproof.invalid')`,
  );
  await db.execute(
    sql`delete from user_teams where user_id in (select id from users where email like '%@pushproof.invalid')`,
  );
  await db.execute(sql`delete from users where email like '%@pushproof.invalid'`);

  currentStep = "cleanup_check";
  const remaining = await db.execute(sql`
    select
      (select count(*) from users where email like '%@pushproof.invalid')::text as users_left,
      (select count(*) from devices)::text as devices_left
  `);
  log("remaining_proof_users", remaining.rows[0]?.users_left ?? "unknown");
  log("cleanup", remaining.rows[0]?.users_left === "0" ? "ok" : "failed");
}

main()
  .catch((error: unknown) => {
    log("error_step", currentStep);
    log("error_detail", safeMessage(error));
    logDatabaseError("database_error", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const workerToClose = pushWorker;
    pushWorker = undefined;
    if (workerToClose !== undefined) await workerToClose.close().catch(() => {});
    const runtimeToClose = pushRuntime;
    pushRuntime = undefined;
    if (runtimeToClose !== undefined) await runtimeToClose.close().catch(() => {});
    redis.disconnect();
    await pool.end().catch(() => {});
  });
