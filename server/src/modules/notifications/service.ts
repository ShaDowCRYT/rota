import {
  DEVICE_NOT_REGISTERED,
  type PushMessage,
  type PushProvider,
  type PushReceiptResult,
} from "../../providers/push/types.js";
import type { NotificationQueue } from "../../jobs/pushQueueAdapter.js";
import { logger } from "../../lib/logger.js";
import type { ActivityService } from "../activity/types.js";
import type { DeviceService } from "../devices/types.js";
import type { TeamsService } from "../teams/types.js";
import type { SettingsService } from "../settings/types.js";
import { isQuietNow, quietDelayMs } from "../settings/quietHours.js";
import { deepLinkFor, isUrgentEvent, notificationGroupFor, recipientsForEvent } from "./recipients.js";
import type {
  NotifyJobData,
  NotifyUserJobData,
  NotificationEvent,
  NotificationLogRepository,
  ReceiptsJobData,
} from "./types.js";

const RECEIPTS_DELAY_MS = 15 * 60 * 1_000;

export interface NotificationProcessorDeps {
  activity: ActivityService;
  teams: TeamsService;
  settings: SettingsService;
  devices: DeviceService;
  notificationLog: NotificationLogRepository;
  queue: NotificationQueue;
  push: PushProvider;
  now: () => Date;
}

export interface NotificationProcessor {
  processNotify(data: NotifyJobData): Promise<void>;
  processNotifyUser(data: NotifyUserJobData): Promise<void>;
  processReceipts(data: ReceiptsJobData): Promise<void>;
}

function messageFor(event: NotificationEvent, teamId: string) {
  const url = deepLinkFor(event.type, teamId);
  let title = "Rota update";
  let body = "You have a new notification.";

  if (event.type === "shift_created") {
    title = "New shift";
    body = "You have a new shift on the schedule.";
  } else if (event.type === "shift_updated") {
    title = "Shift changed";
    body = "One of your shifts changed.";
  } else if (event.type === "shift_deleted") {
    title = "Shift cancelled";
    body = "One of your shifts was cancelled.";
  } else if (event.type === "swap_requested") {
    title = "Swap requested";
    body = "A team member requested a shift swap.";
  } else if (event.type === "swap_approved") {
    title = "Swap approved";
    body = "Your shift swap was approved.";
  } else if (event.type === "swap_rejected") {
    title = "Swap rejected";
    body = "Your shift swap was rejected.";
  } else if (event.type === "swap_cancelled") {
    title = "Swap cancelled";
    body = "A shift swap was cancelled.";
  } else if (event.type.startsWith("billing_")) {
    title = "Billing update";
    body = "There is an update about your team subscription.";
  }

  return { title, body, data: { url } };
}

export function createNotificationProcessor(
  deps: NotificationProcessorDeps,
): NotificationProcessor {
  async function sendNow(event: NotificationEvent, teamId: string, userId: string) {
    if (await deps.notificationLog.has(event.id, userId)) return;

    const settings = await deps.settings.get(userId);
    const group = notificationGroupFor(event.type);
    if (group === undefined || settings.notifTypes[group] === false) return;

    const now = deps.now();
    if (isQuietNow(settings, now) && !isUrgentEvent(event.type)) {
      await deps.queue.enqueueUser(
        { kind: "notify-user", eventId: event.id, teamId, userId },
        quietDelayMs(settings, now),
      );
      return;
    }

    const devices = await deps.devices.listTokensForUser(userId);
    if (devices.length === 0) {
      await deps.notificationLog.mark(event.id, userId);
      return;
    }

    const content = messageFor(event, teamId);
    const messages: PushMessage[] = devices.map((device) => ({
      to: device.expoPushToken,
      ...content,
      sound: "default",
      channelId: "default",
    }));

    const results = await deps.push.send(messages);
    const ticketIds: string[] = [];
    const deviceIdsByTicket: Record<string, string> = {};

    for (const result of results) {
      const message = messages[result.index];
      const device = devices[result.index];
      if (message === undefined || device === undefined) continue;

      if (result.error === DEVICE_NOT_REGISTERED) {
        await deps.devices.deleteByToken(message.to);
      }
      if (result.ticketId !== undefined) {
        ticketIds.push(result.ticketId);
        deviceIdsByTicket[result.ticketId] = device.id;
      }
    }

    await deps.notificationLog.mark(event.id, userId);
    logger.info("push messages delivered", { count: messages.length });

    if (ticketIds.length === 0) return;
    try {
      await deps.queue.enqueueReceipts(
        { kind: "receipts", ticketIds, deviceIdsByTicket },
        RECEIPTS_DELAY_MS,
      );
    } catch {
      logger.warn("receipt job enqueue failed", { count: ticketIds.length });
    }
  }

  return {
    async processNotify(data) {
      const event = await deps.activity.findById(data.teamId, data.eventId);
      if (event === undefined) return;

      const members = await deps.teams.getMembers(data.teamId);
      const recipients = recipientsForEvent(
        event,
        members.map((member) => ({ userId: member.id, role: member.role })),
      );
      for (const userId of recipients) {
        await sendNow(event, data.teamId, userId);
      }
    },

    async processNotifyUser(data) {
      const event = await deps.activity.findById(data.teamId, data.eventId);
      if (event === undefined) return;
      await sendNow(event, data.teamId, data.userId);
    },

    async processReceipts(data) {
      const receipts: Record<string, PushReceiptResult> = await deps.push.getReceipts(
        data.ticketIds,
      );
      let deleted = 0;

      for (const [ticketId, receipt] of Object.entries(receipts)) {
        if (receipt.error !== DEVICE_NOT_REGISTERED) continue;
        const deviceId = data.deviceIdsByTicket[ticketId];
        if (deviceId === undefined) continue;
        await deps.devices.deleteById(deviceId);
        deleted += 1;
      }

      logger.info("push receipts checked", {
        checked: data.ticketIds.length,
        deleted,
      });
    },
  };
}
