import { describe, expect, it } from "vitest";

import { createFakePushQueue } from "../../jobs/pushQueueAdapter.js";
import { DEVICE_NOT_REGISTERED } from "../../providers/push/types.js";
import type {
  PushMessage,
  PushProvider,
  PushReceiptResult,
  PushTicketResult,
} from "../../providers/push/types.js";
import type { ActivityService } from "../activity/types.js";
import type { DeviceService, DeviceTokenRecord } from "../devices/types.js";
import type { SettingsService, SettingsView } from "../settings/types.js";
import type { TeamsService } from "../teams/types.js";
import { unusedActivityService, unusedTeamsService } from "../../test/helpers.js";
import { createNotificationProcessor } from "./service.js";
import type { NotificationLogRepository, ReceiptsJobData } from "./types.js";

const teamId = "11111111-1111-4111-8111-111111111111";
const actorId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const managerId = "44444444-4444-4444-8444-444444444444";

function settingsView(overrides: Partial<SettingsView> = {}): SettingsView {
  return {
    quietEnabled: false,
    quietStartMin: 0,
    quietEndMin: 8 * 60,
    timeZone: "UTC",
    notifTypes: {
      shift_changes: true,
      swaps: true,
      billing: true,
    },
    language: "en",
    theme: "system",
    fieldUpdatedAt: {},
    updatedAt: "2026-01-15T00:00:00.000Z",
    ...overrides,
  };
}

function harness(options: {
  eventType?: string;
  payload?: Record<string, unknown>;
  settings?: SettingsView;
  now?: Date;
  alreadySent?: boolean;
  devices?: DeviceTokenRecord[];
  sendResults?: (messages: readonly PushMessage[]) => PushTicketResult[];
  receipts?: Record<string, PushReceiptResult>;
} = {}) {
  const now = options.now ?? new Date("2026-01-15T12:00:00.000Z");
  const event = {
    id: "event-1",
    type: options.eventType ?? "shift_created",
    actorId,
    payload: options.payload ?? { assigneeId: userId },
    createdAt: now.toISOString(),
  };

  const activity: ActivityService = {
    ...unusedActivityService,
    async findById() {
      return event;
    },
  };

  const teams: TeamsService = {
    ...unusedTeamsService,
    async getMembers() {
      return [
        { id: actorId, email: "owner@test.local", role: "owner" as const },
        { id: managerId, email: "manager@test.local", role: "manager" as const },
        { id: userId, email: "staff@test.local", role: "staff" as const },
      ];
    },
  };

  const records = options.devices ?? [
    { id: "device-1", expoPushToken: "ExpoPushToken[aaa]" },
  ];
  const deletedTokens: string[] = [];
  const deletedIds: string[] = [];
  const devices: DeviceService = {
    async register() {
      throw new Error("unused");
    },
    async remove() {},
    async listTokensForUser() {
      return records;
    },
    async deleteByToken(token) {
      deletedTokens.push(token);
    },
    async deleteById(id) {
      deletedIds.push(id);
    },
  };

  const view = options.settings ?? settingsView();
  const settings: SettingsService = {
    async get() {
      return view;
    },
    async patch() {
      return view;
    },
  };

  const marks: string[] = [];
  const notificationLog: NotificationLogRepository = {
    async has() {
      return options.alreadySent === true;
    },
    async mark(eventId, recipientId) {
      marks.push(`${eventId}:${recipientId}`);
    },
  };

  const sent: PushMessage[][] = [];
  let ticketSequence = 0;
  const provider: PushProvider = {
    async send(messages) {
      sent.push([...messages]);
      if (options.sendResults !== undefined) return options.sendResults(messages);
      return messages.map((_message, index) => {
        ticketSequence += 1;
        return { index, status: "ok" as const, ticketId: `ticket-${ticketSequence}` };
      });
    },
    async getReceipts() {
      return options.receipts ?? {};
    },
  };

  const queue = createFakePushQueue();
  const processor = createNotificationProcessor({
    activity,
    teams,
    settings,
    devices,
    notificationLog,
    queue,
    push: provider,
    now: () => now,
  });

  return { processor, queue, sent, marks, deletedTokens, deletedIds, event };
}

describe("notification processor", () => {
  it("sends nothing for a muted notification group", async () => {
    const env = harness({
      eventType: "swap_requested",
      payload: { targetId: userId },
      settings: settingsView({
        notifTypes: { shift_changes: true, swaps: false, billing: true },
      }),
    });

    await env.processor.processNotify({
      kind: "notify",
      eventId: env.event.id,
      teamId,
    });

    expect(env.sent).toHaveLength(0);
    expect(env.marks).toHaveLength(0);
    expect(env.queue.jobs).toHaveLength(0);
  });

  it("delays a non-urgent notification until quiet hours end", async () => {
    const env = harness({
      eventType: "shift_created",
      now: new Date("2026-01-15T02:00:00.000Z"),
      settings: settingsView({ quietEnabled: true }),
    });

    await env.processor.processNotify({
      kind: "notify",
      eventId: env.event.id,
      teamId,
    });

    expect(env.sent).toHaveLength(0);
    expect(env.queue.jobs).toMatchObject([
      {
        name: "notify-user",
        delayMs: 6 * 60 * 60 * 1_000,
        data: { userId, kind: "notify-user" },
      },
    ]);
  });

  it("sends an urgent billing notification during quiet hours", async () => {
    const env = harness({
      eventType: "billing_access_restricted",
      payload: {},
      now: new Date("2026-01-15T02:00:00.000Z"),
      settings: settingsView({ quietEnabled: true }),
    });

    await env.processor.processNotify({
      kind: "notify",
      eventId: env.event.id,
      teamId,
    });

    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]?.[0]?.data.url).toBe("rota://billing");
    expect(
      env.queue.jobs.some((job) => job.name === "notify-user"),
    ).toBe(false);
  });

  it("skips an event already processed for the user", async () => {
    const env = harness({ eventType: "shift_updated", alreadySent: true });

    await env.processor.processNotifyUser({
      kind: "notify-user",
      eventId: env.event.id,
      teamId,
      userId,
    });

    expect(env.sent).toHaveLength(0);
    expect(env.marks).toHaveLength(0);
  });

  it("deletes invalid tokens from send results and receipts", async () => {
    const env = harness({
      eventType: "shift_updated",
      devices: [
        { id: "device-1", expoPushToken: "ExpoPushToken[aaa]" },
        { id: "device-2", expoPushToken: "ExpoPushToken[bbb]" },
      ],
      sendResults: () => [
        { index: 0, status: "error", error: DEVICE_NOT_REGISTERED },
        { index: 1, status: "ok", ticketId: "ticket-1" },
      ],
      receipts: { "ticket-1": { status: "error", error: DEVICE_NOT_REGISTERED } },
    });

    await env.processor.processNotify({
      kind: "notify",
      eventId: env.event.id,
      teamId,
    });

    expect(env.sent[0]?.[0]?.data.url).toBe(`rota://team/${teamId}/schedule`);
    expect(env.deletedTokens).toEqual(["ExpoPushToken[aaa]"]);
    const receiptsJob = env.queue.jobs.find((job) => job.name === "receipts");
    expect(receiptsJob?.data.kind).toBe("receipts");
    if (receiptsJob?.data.kind !== "receipts") throw new Error("Expected receipts job");
    const data: ReceiptsJobData = receiptsJob.data;

    await env.processor.processReceipts(data);

    expect(env.deletedIds).toEqual(["device-2"]);
    expect(env.marks).toEqual([`${env.event.id}:${userId}`]);
  });
});
