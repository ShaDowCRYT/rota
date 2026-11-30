import type { Job } from "bullmq";

import type { PushJobData } from "./types.js";
import {
  createNotificationProcessor,
  type NotificationProcessor,
  type NotificationProcessorDeps,
} from "./service.js";

export function createNotificationJobProcessor(deps: NotificationProcessorDeps) {
  const processor: NotificationProcessor = createNotificationProcessor(deps);

  return async (job: Job<PushJobData>): Promise<void> => {
    const data = job.data;
    if (job.name !== data.kind) {
      throw new Error("Push job name does not match its data");
    }

    if (data.kind === "notify") {
      await processor.processNotify(data);
      return;
    }
    if (data.kind === "notify-user") {
      await processor.processNotifyUser(data);
      return;
    }
    await processor.processReceipts(data);
  };
}
