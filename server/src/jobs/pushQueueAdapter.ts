import { randomUUID } from "node:crypto";

import type {
  NotifyJobData,
  NotifyUserJobData,
  PushJobData,
  ReceiptsJobData,
} from "../modules/notifications/types.js";
import type { PushQueueRuntime } from "./pushQueue.js";

export interface NotificationQueue {
  enqueueEvent(data: NotifyJobData): Promise<void>;
  enqueueUser(data: NotifyUserJobData, delayMs: number): Promise<void>;
  enqueueReceipts(data: ReceiptsJobData, delayMs: number): Promise<void>;
  close(): Promise<void>;
}

export interface FakeQueuedJob {
  name: "notify" | "notify-user" | "receipts";
  data: PushJobData;
  jobId: string;
  delayMs: number;
}

export function createPushQueueAdapter(runtime: PushQueueRuntime): NotificationQueue {
  return {
    async enqueueEvent(data) {
      await runtime.queue.add("notify", data, { jobId: `notify-${data.eventId}` });
    },
    async enqueueUser(data, delayMs) {
      await runtime.queue.add("notify-user", data, {
        jobId: `notify-${data.eventId}-${data.userId}`,
        delay: delayMs,
      });
    },
    async enqueueReceipts(data, delayMs) {
      await runtime.queue.add("receipts", data, {
        jobId: `receipts-${randomUUID()}`,
        delay: delayMs,
      });
    },
    async close() {
      await runtime.close();
    },
  };
}

export function createFakePushQueue(): NotificationQueue & {
  jobs: FakeQueuedJob[];
} {
  const jobs: FakeQueuedJob[] = [];
  const jobIds = new Set<string>();

  async function add(
    name: FakeQueuedJob["name"],
    data: PushJobData,
    jobId: string,
    delayMs: number,
  ): Promise<void> {
    if (jobIds.has(jobId)) return;
    jobIds.add(jobId);
    jobs.push({ name, data, jobId, delayMs });
  }

  return {
    jobs,
    async enqueueEvent(data) {
      await add("notify", data, `notify-${data.eventId}`, 0);
    },
    async enqueueUser(data, delayMs) {
      await add(
        "notify-user",
        data,
        `notify-${data.eventId}-${data.userId}`,
        delayMs,
      );
    },
    async enqueueReceipts(data, delayMs) {
      await add("receipts", data, `receipts:${randomUUID()}`, delayMs);
    },
    async close() {},
  };
}
