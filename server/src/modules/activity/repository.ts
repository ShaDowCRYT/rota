import { sql } from "drizzle-orm";

import { getShardForRead } from "../../db/shard.js";
import { toDate } from "../../lib/time.js";
import type { SqlExecutor } from "../../db/types.js";
import type { ActivityRepository, ActivityRow } from "./types.js";

function toActivityRow(row: Record<string, unknown>): ActivityRow {
  const payload = row.payload;
  return {
    id: String(row.id),
    type: String(row.type),
    actorId: String(row.actor_id),
    payload:
      typeof payload === "object" && payload !== null
        ? (payload as Record<string, unknown>)
        : {},
    createdAtText: String(row.created_at_text),
    createdAtDate: toDate(row.created_at),
  };
}

export function createActivityRepository(): ActivityRepository {
  return {
    async append(executor: SqlExecutor, event) {
      const result = await executor.execute(sql`
        insert into activity_events (team_id, type, actor_id, payload)
        values (
          ${event.teamId},
          ${event.type},
          ${event.actorId},
          ${JSON.stringify(event.payload)}::jsonb
        )
        returning id::text as id
      `);
      const id = result.rows[0]?.id;
      if (typeof id !== "string") throw new Error("Activity insert returned no id");
      return id;
    },

    async findById(teamId, eventId, options) {
      const shard = await getShardForRead(teamId, options?.consistency);
      const result = await shard.execute(sql`
        select
          id::text as id,
          type,
          actor_id::text as actor_id,
          payload,
          created_at::text as created_at_text,
          created_at
        from activity_events
        where team_id = ${teamId} and id = ${eventId}::uuid
        limit 1
      `);
      const row = result.rows[0];
      if (row === undefined) return undefined;

      const mapped = toActivityRow(row);
      return {
        id: mapped.id,
        type: mapped.type,
        actorId: mapped.actorId,
        payload: mapped.payload,
        createdAt: mapped.createdAtDate.toISOString(),
      };
    },

    async list(teamId, cursorTimeText, cursorId, limit, options) {
      const cursorCondition =
        cursorTimeText === undefined || cursorId === undefined
          ? sql`true`
          : sql`(created_at, id) < (${cursorTimeText}::timestamptz, ${cursorId}::uuid)`;

      const shard = await getShardForRead(teamId, options?.consistency);
      const result = await shard.execute(sql`
        select
          id::text as id,
          type,
          actor_id::text as actor_id,
          payload,
          created_at::text as created_at_text,
          created_at
        from activity_events
        where team_id = ${teamId} and ${cursorCondition}
        order by activity_events.created_at desc, activity_events.id desc
        limit ${limit + 1}
      `);

      const rows = result.rows.map(toActivityRow);
      return {
        rows: rows.slice(0, limit),
        hasMore: rows.length > limit,
      };
    },

    async cursorTimeIsValid(teamId, text, options) {
      try {
        const shard = await getShardForRead(teamId, options?.consistency);
        await shard.execute(sql`select ${text}::timestamptz`);
        return true;
      } catch {
        return false;
      }
    },
  };
}
