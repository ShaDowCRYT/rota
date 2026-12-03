import { type AppCache, getCache } from "../../lib/cache.js";
import { getPostgresErrorCode, HttpError } from "../../lib/errors.js";
import type {
  ActivityRepository,
  ActivityRow,
  ActivityService,
} from "./types.js";

const base64UrlPattern = /^[A-Za-z0-9_-]+$/;
const timestampTextPattern =
  /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function invalidCursor(): HttpError {
  return new HttpError(400, "Invalid cursor");
}

const invalidCursorDatabaseCodes = new Set(["22007", "22008", "22P02"]);

function isInvalidCursorDatabaseError(error: unknown): boolean {
  const code = getPostgresErrorCode(error);
  return code !== undefined && invalidCursorDatabaseCodes.has(code);
}

function decodeCursor(cursor: string): { time: string; id: string } {
  if (!base64UrlPattern.test(cursor)) {
    throw invalidCursor();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalidCursor();
  }

  if (typeof parsed !== "object" || parsed === null) {
    throw invalidCursor();
  }

  const record = parsed as Record<string, unknown>;
  const time = record.t;
  const id = record.i;

  if (
    typeof time !== "string" ||
    !timestampTextPattern.test(time) ||
    typeof id !== "string" ||
    !uuidPattern.test(id)
  ) {
    throw invalidCursor();
  }

  return { time, id };
}

function encodeCursor(time: string, id: string): string {
  return Buffer.from(JSON.stringify({ t: time, i: id })).toString("base64url");
}

export function createActivityService(
  repository: ActivityRepository,
  cache?: AppCache,
): ActivityService {
  const resolveCache = (): AppCache => cache ?? getCache();

  return {
    async list(teamId, cursor, limit) {
      const decoded = cursor === undefined ? undefined : decodeCursor(cursor);

      if (decoded === undefined) {
        const cached = await resolveCache().getFeedFirstPage(teamId, limit);
        if (cached !== undefined) {
          return cached;
        }
      }

      let pageRows: { rows: ActivityRow[]; hasMore: boolean };
      try {
        pageRows = await repository.list(
          teamId,
          decoded?.time,
          decoded?.id,
          limit,
        );
      } catch (error) {
        if (isInvalidCursorDatabaseError(error)) {
          throw invalidCursor();
        }
        throw error;
      }

      const { rows, hasMore } = pageRows;

      const last = rows[rows.length - 1];
      const page = {
        items: rows.map((row) => ({
          id: row.id,
          type: row.type,
          actorId: row.actorId,
          payload: row.payload,
          createdAt: row.createdAtDate.toISOString(),
        })),
        nextCursor:
          hasMore && last !== undefined
            ? encodeCursor(last.createdAtText, last.id)
            : null,
      };

      if (decoded === undefined) {
        await resolveCache().setFeedFirstPage(teamId, limit, page);
      }

      return page;
    },

    async findById(teamId, eventId) {
      return repository.findById(teamId, eventId);
    },

    async record(executor, event) {
      return repository.append(executor, event);
    },
  };
}
