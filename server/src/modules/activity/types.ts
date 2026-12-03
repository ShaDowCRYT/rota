import type { ReadOptions } from "../../db/readRouting.js";
import type { SqlExecutor } from "../../db/types.js";

export interface ActivityEventInput {
  teamId: string;
  type: string;
  actorId: string;
  payload: Record<string, unknown>;
}

export interface ActivityEventView {
  id: string;
  type: string;
  actorId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ActivityPage {
  items: ActivityEventView[];
  nextCursor: string | null;
}

export interface ActivityRow {
  id: string;
  type: string;
  actorId: string;
  payload: Record<string, unknown>;
  createdAtText: string;
  createdAtDate: Date;
}

export interface ActivityRepository {
  append(executor: SqlExecutor, event: ActivityEventInput): Promise<string>;
  findById(
    teamId: string,
    eventId: string,
    options?: ReadOptions,
  ): Promise<ActivityEventView | undefined>;
  list(
    teamId: string,
    cursorTimeText: string | undefined,
    cursorId: string | undefined,
    limit: number,
    options?: ReadOptions,
  ): Promise<{ rows: ActivityRow[]; hasMore: boolean }>;
  cursorTimeIsValid(
    teamId: string,
    text: string,
    options?: ReadOptions,
  ): Promise<boolean>;
}

export interface ActivityService {
  list(
    teamId: string,
    cursor: string | undefined,
    limit: number,
  ): Promise<ActivityPage>;
  findById(teamId: string, eventId: string): Promise<ActivityEventView | undefined>;
  record(executor: SqlExecutor, event: ActivityEventInput): Promise<string>;
}
