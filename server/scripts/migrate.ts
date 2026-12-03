import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

import { logDatabaseError } from "./safeDatabaseError.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(currentDir, "../../.env"),
  quiet: true,
});

const directUrl = process.env.DATABASE_URL_DIRECT?.trim() || undefined;
const shardBUrl = process.env.SHARD_B_URL?.trim() || undefined;
const shardBDirectUrl = process.env.SHARD_B_URL_DIRECT?.trim() || undefined;

if (!directUrl) {
  process.stderr.write("DATABASE_URL_DIRECT is required to run migrations.\n");
  process.exit(1);
}

if (Boolean(shardBUrl) !== Boolean(shardBDirectUrl)) {
  process.stderr.write(
    "SHARD_B_URL and SHARD_B_URL_DIRECT must be set together.\n",
  );
  process.exit(1);
}

async function main(): Promise<void> {
  const primaryPool = new Pool({ connectionString: directUrl });
  let shardBPool: Pool | undefined;

  try {
    const primary = drizzle(primaryPool);

    await migrate(primary, {
      migrationsFolder: path.resolve(currentDir, "../drizzle/global"),
      migrationsTable: "drizzle_migrations_global",
    });

    await migrate(primary, {
      migrationsFolder: path.resolve(currentDir, "../drizzle/shard"),
      migrationsTable: "drizzle_migrations_shard",
    });

    await primaryPool.query(
      "insert into team_shards (team_id, shard) select id, 0 from teams on conflict (team_id) do nothing",
    );

    if (shardBDirectUrl !== undefined) {
      shardBPool = new Pool({ connectionString: shardBDirectUrl });
      await migrate(drizzle(shardBPool), {
        migrationsFolder: path.resolve(currentDir, "../drizzle/shard"),
        migrationsTable: "drizzle_migrations_shard",
      });
    }

    process.stdout.write(
      shardBDirectUrl === undefined
        ? "Migrations completed for primary.\n"
        : "Migrations completed for primary and shard B.\n",
    );
  } finally {
    await primaryPool.end();
    if (shardBPool !== undefined) {
      await shardBPool.end();
    }
  }
}

main().catch((error: unknown) => {
  logDatabaseError("database_error", error);
  process.exitCode = 1;
});
