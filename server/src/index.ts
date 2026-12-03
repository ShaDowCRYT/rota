import * as Sentry from "@sentry/node";
import { createRemoteJWKSet } from "jose";

import { createApp } from "./app.js";
import { env, paymentsEnabled } from "./config/env.js";
import {
  checkDatabase,
  closePool,
  getPoolStats,
  getReadDatabase,
  getShardDatabase,
  getShardReadDatabase,
} from "./db/pool.js";
import {
  configureReadYourWrites,
  createRedisReadYourWrites,
} from "./db/readYourWrites.js";
import { configureShards } from "./db/shard.js";
import { createShardDirectory } from "./db/shardDirectory.js";
import { runShardTransaction } from "./db/transaction.js";
import { getErrorMessage } from "./lib/errors.js";
import { logger } from "./lib/logger.js";
import { createPasswordService } from "./lib/password.js";
import { checkRedis, closeRedis, getRedis } from "./lib/redis.js";
import { initSentry } from "./lib/sentry.js";
import { createTokenIssuer } from "./lib/tokens.js";
import { errorHandler } from "./middleware/errorHandler.js";
import {
  createRedisFixedWindowLimiter,
  type RedisLike,
} from "./middleware/rateLimit.js";
import { createActivityRepository } from "./modules/activity/repository.js";
import { createActivityService } from "./modules/activity/service.js";
import { createAuthRepository } from "./modules/auth/repository.js";
import { createPasswordResetRepository } from "./modules/auth/resetRepository.js";
import { createAuthService } from "./modules/auth/service.js";
import { createDeviceRepository } from "./modules/devices/repository.js";
import { createDeviceService } from "./modules/devices/service.js";
import { createSettingsRepository } from "./modules/settings/repository.js";
import { createSettingsService } from "./modules/settings/service.js";
import { createNotificationEnqueuer } from "./modules/notifications/enqueue.js";
import { createNotificationLogRepository } from "./modules/notifications/repository.js";
import { createNotificationJobProcessor } from "./modules/notifications/worker.js";
import { createShiftsRepository } from "./modules/shifts/repository.js";
import { createShiftsService } from "./modules/shifts/service.js";
import { createSwapsRepository } from "./modules/swaps/repository.js";
import { createSwapsService } from "./modules/swaps/service.js";
import { createTeamsRepository } from "./modules/teams/repository.js";
import { createTeamsService } from "./modules/teams/service.js";
import { configureSeatLimitService } from "./modules/teams/seats.js";
import { createBillingRepository } from "./modules/billing/repository.js";
import { createBillingService } from "./modules/billing/service.js";
import { createIdempotencyRepository } from "./modules/billing/idempotencyRepository.js";
import { createPaymentRepository } from "./modules/billing/paymentRepository.js";
import { createDevEmailSender } from "./providers/email.js";
import { createExpoPushProvider } from "./providers/push/expo.js";
import { createFlutterwaveProvider } from "./providers/payments/flutterwave.js";
import {
  createBillingMaintenanceQueue,
  createBillingMaintenanceWorker,
  createBillingQueue,
  createBillingWorker,
} from "./jobs/billingQueue.js";
import {
  createBillingMaintenanceQueueAdapter,
  createBillingQueueAdapter,
} from "./jobs/billingQueueAdapter.js";
import { createBillingWebhookWorker } from "./modules/billing/worker.js";
import { createBillingMaintenanceProcessor } from "./modules/billing/maintenance.js";
import { reenqueueUnprocessedWebhookEvents } from "./modules/billing/recovery.js";
import { configureCache, createRedisCache } from "./lib/cache.js";
import { createPushQueue, createPushWorker } from "./jobs/pushQueue.js";
import { createPushQueueAdapter } from "./jobs/pushQueueAdapter.js";

initSentry({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV });

const database = getShardDatabase(0);
const readDatabase = getReadDatabase();
const redis = getRedis(env.REDIS_URL);
configureCache(
  createRedisCache({
    enabled: env.CACHE_ENABLED,
    store: {
      get: (key) => redis.get(key),
      set: (key, value, mode, seconds) => redis.set(key, value, mode, seconds),
      del: (...keys) => redis.del(...keys),
      incr: (key) => redis.incr(key),
      expire: (key, seconds) => redis.expire(key, seconds),
    },
  }),
);
if (env.DATABASE_READ_URL !== undefined) {
  configureReadYourWrites(
    createRedisReadYourWrites({
      get: (key) => redis.get(key),
      set: (key, value, mode, seconds) => redis.set(key, value, mode, seconds),
    }),
  );
}
const shardCount = env.SHARD_B_URL === undefined ? 1 : 2;
const shardDirectory = createShardDirectory({
  db: database,
  shardCount,
  cache: {
    get: (key) => redis.get(key),
    set: (key, value, mode, seconds) => redis.set(key, value, mode, seconds),
    del: (key) => redis.del(key),
  },
});
configureShards({
  shardCount,
  getDatabase: (shard, mode) =>
    mode === "read" ? getShardReadDatabase(shard) : getShardDatabase(shard),
  directory: shardDirectory,
});
logger.info("shards configured", { count: shardCount });

if (process.env.LOG_POOL_STATS === "true") {
  const poolStatsTimer = setInterval(() => {
    logger.info("database pool stats", { pools: getPoolStats() });
  }, 5000);
  poolStatsTimer.unref();
}

const passwords = createPasswordService();
const authService = createAuthService({
  repository: createAuthRepository(database, readDatabase),
  passwords,
  tokens: createTokenIssuer({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  }),
  refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
});

const teamsService = createTeamsService({
  repository: createTeamsRepository(database, readDatabase),
  authService,
  inviteTtlDays: env.INVITE_TTL_DAYS,
});

const paymentProvider =
  paymentsEnabled && env.FLUTTERWAVE_SECRET_KEY && env.FLUTTERWAVE_SECRET_HASH
    ? createFlutterwaveProvider({
        secretKey: env.FLUTTERWAVE_SECRET_KEY,
        secretHash: env.FLUTTERWAVE_SECRET_HASH,
      })
    : undefined;

const billingQueueRuntime =
  paymentsEnabled && env.REDIS_URL ? createBillingQueue({ redisUrl: env.REDIS_URL }) : undefined;
const billingQueue = billingQueueRuntime ? createBillingQueueAdapter(billingQueueRuntime) : undefined;
const billingMaintenanceRuntime =
  paymentsEnabled && env.REDIS_URL ? createBillingMaintenanceQueue({ redisUrl: env.REDIS_URL }) : undefined;
const billingMaintenanceQueue = billingMaintenanceRuntime
  ? createBillingMaintenanceQueueAdapter(billingMaintenanceRuntime)
  : undefined;
const emailSender = createDevEmailSender(env.NODE_ENV);

const activityService = createActivityService(createActivityRepository());
const deviceService = createDeviceService({
  repository: createDeviceRepository(database, readDatabase),
  now: () => new Date(),
});
const settingsService = createSettingsService({
  repository: createSettingsRepository(database, readDatabase),
  now: () => new Date(),
});
const pushRuntime = env.REDIS_URL ? createPushQueue({ redisUrl: env.REDIS_URL }) : undefined;
const pushQueue = pushRuntime ? createPushQueueAdapter(pushRuntime) : undefined;
const notificationEnqueuer = createNotificationEnqueuer(pushQueue);
const billingService = createBillingService({
  repository: createBillingRepository(database, readDatabase),
  paymentRepository: createPaymentRepository(),
  idempotencyRepository: createIdempotencyRepository(),
  globalDb: database,
  provider: paymentProvider,
  paymentsEnabled,
  currency: env.BILLING_CURRENCY,
  publicApiUrl: env.PUBLIC_API_URL,
  transactions: runShardTransaction,
  now: () => new Date(),
  redis: {
    set: (key, value, mode, seconds, nx) => redis.set(key, value, mode, seconds, nx),
    eval: (script, keys, args) =>
      redis.eval(script, keys.length, ...keys, ...args) as Promise<unknown>,
  },
  activity: activityService,
});
configureSeatLimitService(billingService);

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

const limiterRedis: RedisLike = {
  incr: (key) => redis.incr(key),
  expire: (key, seconds) => redis.expire(key, seconds),
  eval: (script, keys, args) =>
    redis.eval(script, keys.length, ...keys, ...args) as Promise<number>,
};

const app = createApp({
  checkDatabase,
  checkRedis: () => checkRedis(env.REDIS_URL),
  authService,
  limiter: createRedisFixedWindowLimiter(limiterRedis),
  teamsService,
  billingService,
  activityService,
  shiftsService,
  swapsService,
  deviceService,
  settingsService,
  resetRepository: createPasswordResetRepository(database, readDatabase),
  passwords,
  emailSender,
  resetTtlMinutes: env.RESET_TOKEN_TTL_MINUTES,
  trustProxyHops: env.TRUST_PROXY_HOPS,
  googleAudience: env.GOOGLE_WEB_CLIENT_ID,
  googleJwks: createRemoteJWKSet(
    new URL("https://www.googleapis.com/oauth2/v3/certs"),
  ),
  paymentProvider,
  paymentsEnabled,
  billingQueue: billingQueue ?? undefined,
});

let billingWorker: ReturnType<typeof createBillingWorker> | undefined;
if (env.RUN_WORKER && paymentsEnabled && paymentProvider && env.REDIS_URL) {
  billingWorker = createBillingWorker(
    { redisUrl: env.REDIS_URL },
    createBillingWebhookWorker({
      provider: paymentProvider,
      repository: createBillingRepository(database),
      paymentRepository: createPaymentRepository(),
      transactions: runShardTransaction,
      activity: activityService,
      notifications: notificationEnqueuer,
      now: () => new Date(),
    }),
  );
  void reenqueueUnprocessedWebhookEvents(billingQueue!, 100).then((count) => {
    if (count > 0) logger.info("re-enqueued unprocessed billing webhooks", { count });
  });
}

let billingMaintenanceWorker: ReturnType<typeof createBillingMaintenanceWorker> | undefined;
if (
  env.RUN_WORKER &&
  paymentsEnabled &&
  paymentProvider &&
  env.REDIS_URL &&
  billingMaintenanceQueue !== undefined
) {
  billingMaintenanceWorker = createBillingMaintenanceWorker(
    { redisUrl: env.REDIS_URL },
    createBillingMaintenanceProcessor({
      repository: createBillingRepository(database),
      paymentRepository: createPaymentRepository(),
      transactions: runShardTransaction,
      provider: paymentProvider,
      email: emailSender,
      activity: activityService,
      notifications: notificationEnqueuer,
      currency: env.BILLING_CURRENCY,
      ensureRenewalCheckout: (teamId, paymentId, email) =>
        billingService.createRenewalCheckout(teamId, paymentId, email),
      now: () => new Date(),
      limit: 100,
    }),
  );
  void billingMaintenanceQueue.enqueueNow("startup").catch((error) => {
    logger.error("failed to enqueue startup billing maintenance", {
      error: getErrorMessage(error),
    });
  });
}

let pushWorker: ReturnType<typeof createPushWorker> | undefined;
if (env.RUN_WORKER && env.REDIS_URL && pushQueue !== undefined) {
  pushWorker = createPushWorker(
    { redisUrl: env.REDIS_URL },
    createNotificationJobProcessor({
      activity: activityService,
      teams: teamsService,
      settings: settingsService,
      devices: deviceService,
      notificationLog: createNotificationLogRepository(database, readDatabase),
      queue: pushQueue,
      push: createExpoPushProvider(),
      now: () => new Date(),
    }),
  );
}

Sentry.setupExpressErrorHandler(app);
app.use(errorHandler);

const server = app.listen(env.PORT, "0.0.0.0", () => {
  logger.info("server listening", { port: env.PORT });
});

let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info("shutdown requested", { signal });

  let exitCode = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  } catch (error) {
    logger.error("failed to close http server", {
      error: getErrorMessage(error),
    });
    exitCode = 1;
  }

  if (billingWorker !== undefined) {
    try {
      await billingWorker.close();
    } catch (error) {
      logger.error("failed to close billing worker", {
        error: getErrorMessage(error),
      });
      exitCode = 1;
    }
  }
  if (billingMaintenanceWorker !== undefined) {
    try {
      await billingMaintenanceWorker.close();
    } catch (error) {
      logger.error("failed to close billing maintenance worker", {
        error: getErrorMessage(error),
      });
      exitCode = 1;
    }
  }
  if (pushWorker !== undefined) {
    try {
      await pushWorker.close();
    } catch (error) {
      logger.error("failed to close push worker", {
        error: getErrorMessage(error),
      });
      exitCode = 1;
    }
  }
  if (billingMaintenanceRuntime !== undefined) {
    try {
      await billingMaintenanceRuntime.close();
    } catch (error) {
      logger.error("failed to close billing maintenance queue", {
        error: getErrorMessage(error),
      });
      exitCode = 1;
    }
  }
  if (billingQueueRuntime !== undefined) {
    try {
      await billingQueueRuntime.close();
    } catch (error) {
      logger.error("failed to close billing queue", {
        error: getErrorMessage(error),
      });
      exitCode = 1;
    }
  }
  if (pushRuntime !== undefined) {
    try {
      await pushRuntime.close();
    } catch (error) {
      logger.error("failed to close push queue", {
        error: getErrorMessage(error),
      });
      exitCode = 1;
    }
  }

  try {
    await closeRedis();
  } catch (error) {
    logger.error("failed to close redis", {
      error: getErrorMessage(error),
    });
    exitCode = 1;
  }

  try {
    await closePool();
  } catch (error) {
    logger.error("failed to close database pool", {
      error: getErrorMessage(error),
    });
    exitCode = 1;
  }

  process.exit(exitCode);
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
