import { getShardFor } from "./shard.js";
import type { TransactionRunner } from "./types.js";

export const runShardTransaction: TransactionRunner = async (teamId, work) => {
  const shard = await getShardFor(teamId);
  return shard.transaction((tx) => work(tx));
};
