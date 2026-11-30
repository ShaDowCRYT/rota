import { Queue, Worker, type JobsOptions, type Processor } from "bullmq";
import { Redis } from "ioredis";

import { logger } from "../lib/logger.js";
import type { PushJobData } from "../modules/notifications/types.js";

export const PUSH_QUEUE = "push-notifications";

const defaultJobOptions: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: 100,
  removeOnFail: false,
};

export interface PushQueueSettings {
  redisUrl: string;
  queueName?: string;
}

export interface PushQueueRuntime {
  queue: Queue<PushJobData>;
  connection: Redis;
  close: () => Promise<void>;
}

export interface PushWorkerRuntime {
  worker: Worker<PushJobData>;
  connection: Redis;
  close: () => Promise<void>;
}

function createBullConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export function createPushQueue(settings: PushQueueSettings): PushQueueRuntime {
  const connection = createBullConnection(settings.redisUrl);
  const queue = new Queue<PushJobData>(settings.queueName ?? PUSH_QUEUE, {
    connection,
    defaultJobOptions,
  });

  return {
    queue,
    connection,
    close: async () => {
      await queue.close();
      connection.disconnect();
    },
  };
}

export function createPushWorker(
  settings: PushQueueSettings,
  processor: Processor<PushJobData>,
): PushWorkerRuntime {
  const connection = createBullConnection(settings.redisUrl);
  const worker = new Worker<PushJobData>(settings.queueName ?? PUSH_QUEUE, processor, {
    connection,
    concurrency: 4,
    lockDuration: 60_000,
    drainDelay: 30_000,
    stalledInterval: 60_000,
    maxStalledCount: 1,
  });

  worker.on("completed", (job) => {
    logger.info("push job completed", {
      jobName: job.name,
      attempts: job.attemptsMade + 1,
      count: 1,
    });
  });

  worker.on("failed", (job, error) => {
    logger.error("push job failed", {
      jobName: job?.name ?? "unknown",
      attempts: job?.attemptsMade ?? 0,
      errorType: error?.name ?? "UnknownError",
      count: 1,
    });
  });

  worker.on("error", (error) => {
    logger.error("push worker error", {
      errorType: error.name,
      count: 1,
    });
  });

  return {
    worker,
    connection,
    close: async () => {
      await worker.close();
      connection.disconnect();
    },
  };
}
