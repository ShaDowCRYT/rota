import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";
import { Pool } from "pg";

import { logDatabaseError } from "./safeDatabaseError.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, "../../.env"), quiet: true });

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const runTag = randomBytes(6).toString("hex");

interface ParsedArgs {
  teamId: string;
  count: number;
  prefix: string;
}

function parseArgs(args: readonly string[]): ParsedArgs {
  const teamIndex = args.indexOf("--team");
  const countIndex = args.indexOf("--count");
  const prefixIndex = args.indexOf("--prefix");
  const teamId = teamIndex === -1 ? undefined : args[teamIndex + 1];
  const countText = countIndex === -1 ? undefined : args[countIndex + 1];
  const prefix = prefixIndex === -1 ? `feed-${runTag}` : args[prefixIndex + 1];

  if (teamId === undefined || !UUID_PATTERN.test(teamId)) {
    throw new Error("invalid --team value");
  }
  const count = Number.parseInt(countText ?? "", 10);
  if (!Number.isInteger(count) || count < 1 || count > 500) {
    throw new Error("--count must be an integer from 1 to 500");
  }
  if (prefix === undefined || !/^[a-z0-9][a-z0-9-]{0,30}$/.test(prefix)) {
    throw new Error("--prefix must be lowercase letters, digits, or hyphens");
  }

  return { teamId, count, prefix };
}

async function main(): Promise<void> {
  const { teamId, count, prefix } = parseArgs(process.argv.slice(2));
  const connectionString =
    process.env.LOADTEST_DATABASE_URL?.trim() ||
    process.env.DATABASE_URL_DIRECT?.trim() ||
    process.env.DATABASE_URL?.trim();
  if (connectionString === undefined || connectionString === "") {
    throw new Error("database URL is required");
  }

  const pool = new Pool({ connectionString });
  try {
    const ownerResult = await pool.query<{ ownerId: string }>(
      `select owner_id::text as "ownerId" from teams where id = $1::uuid`,
      [teamId],
    );
    const ownerId = ownerResult.rows[0]?.ownerId;
    if (ownerId === undefined) throw new Error("team not found");

    const owner = await pool.query<{ passwordHash: string | null }>(
      `select password_hash as "passwordHash" from users where id = $1::uuid`,
      [ownerId],
    );
    const passwordHash = owner.rows[0]?.passwordHash;
    if (passwordHash === null || passwordHash === undefined) {
      throw new Error("team owner has no password");
    }

    const emails: string[] = [];
    for (let index = 1; index <= count; index += 1) {
      emails.push(`${prefix}-${index}@example.invalid`);
    }

    const inserted = await pool.query<{ id: string }>(
      `insert into users (email, password_hash)
       select email, $2 from unnest($1::text[]) as e(email)
       on conflict (email) do update set password_hash = excluded.password_hash
       returning id::text as id`,
      [emails, passwordHash],
    );
    const userIds = inserted.rows.map((row) => row.id);
    if (userIds.length !== count) throw new Error("user insert count mismatch");

    await pool.query(
      `insert into memberships (team_id, user_id, role)
       select $1::uuid, id, 'staff'::membership_role
       from unnest($2::uuid[]) as id
       on conflict (team_id, user_id) do nothing`,
      [teamId, userIds],
    );
    await pool.query(
      `insert into user_teams (user_id, team_id)
       select id, $1::uuid
       from unnest($2::uuid[]) as id
       on conflict (user_id, team_id) do nothing`,
      [teamId, userIds],
    );

    process.stdout.write(
      `${JSON.stringify({
        teamId,
        prefix,
        users: userIds.length,
        passwordCopied: true,
      })}\n`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  logDatabaseError("database_error", error);
  process.exitCode = 1;
});
