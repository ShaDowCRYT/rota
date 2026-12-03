import { AsyncLocalStorage } from "node:async_hooks";

export interface DbQueryMetrics {
  count: number;
}

const storage = new AsyncLocalStorage<DbQueryMetrics>();

export function createDbQueryMetrics(): DbQueryMetrics {
  return { count: 0 };
}

export function runWithDbQueryMetrics<T>(
  metrics: DbQueryMetrics,
  work: () => T,
): T {
  return storage.run(metrics, work);
}

export function recordDbQuery(): void {
  const metrics = storage.getStore();
  if (metrics !== undefined) {
    metrics.count += 1;
  }
}

export function dbQueryLoggingEnabled(): boolean {
  return process.env.LOG_DB_QUERY_COUNT === "true";
}
