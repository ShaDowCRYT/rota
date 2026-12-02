import { AsyncLocalStorage } from "node:async_hooks";

export type ReadConsistency = "eventual" | "strong";

export interface ReadOptions {
  consistency?: ReadConsistency;
}

interface ReadRoutingContext {
  forcePrimary: boolean;
}

const storage = new AsyncLocalStorage<ReadRoutingContext>();

export function runWithReadRouting<T>(forcePrimary: boolean, work: () => T): T {
  return storage.run({ forcePrimary }, work);
}

export function shouldUsePrimary(consistency?: ReadConsistency): boolean {
  if (consistency === "strong") {
    return true;
  }
  return storage.getStore()?.forcePrimary !== false;
}

export function chooseRead<T>(
  read: T,
  write: T,
  consistency?: ReadConsistency,
): T {
  return shouldUsePrimary(consistency) ? write : read;
}
