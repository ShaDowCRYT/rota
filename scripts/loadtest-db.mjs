import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverDir = path.join(root, "server");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const rawUrl = process.env.LOADTEST_DATABASE_URL?.trim();

if (!rawUrl) {
  fail(
    "LOADTEST_DATABASE_URL is required. Start the loadtest database with " +
      "`docker compose --profile loadtest up -d loadtest-db` and set " +
      "LOADTEST_DATABASE_URL to the local connection string.",
  );
}

let parsed;
try {
  parsed = new URL(rawUrl);
} catch {
  fail("LOADTEST_DATABASE_URL is not a valid URL.");
}

if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
  fail("LOADTEST_DATABASE_URL must be a postgres:// or postgresql:// URL.");
}

const host = parsed.hostname.toLowerCase();
if (host !== "localhost" && host !== "127.0.0.1") {
  fail(
    `Refusing to run: LOADTEST_DATABASE_URL host must be localhost or 127.0.0.1, got ${host}.`,
  );
}

const migrationEnv = {
  ...process.env,
  DATABASE_URL: rawUrl,
  DATABASE_URL_DIRECT: rawUrl,
  DATABASE_READ_URL: "",
  SHARD_B_URL: "",
  SHARD_B_URL_DIRECT: "",
};

if (!migrationEnv.NODE_ENV) {
  migrationEnv.NODE_ENV = "development";
}

process.stdout.write(
  "Running global and shard migrations against the local loadtest database (single-shard mode).\n",
);

const migration = spawnSync(npmCommand, ["run", "db:migrate"], {
  cwd: serverDir,
  env: migrationEnv,
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (migration.error) {
  fail(`Migration command failed: ${migration.error.message}`);
}
if (migration.status !== 0) {
  fail(`Migrations failed with exit code ${migration.status}.`);
}

process.stdout.write(
  [
    "",
    "Migrations complete.",
    "",
    "Run these in the current PowerShell session (the URL is not echoed):",
    "",
    "  $env:DATABASE_URL = $env:LOADTEST_DATABASE_URL",
    "  $env:DATABASE_URL_DIRECT = $env:LOADTEST_DATABASE_URL",
    "  $env:DATABASE_READ_URL = $env:LOADTEST_DATABASE_URL",
    "  $env:SHARD_B_URL = $env:LOADTEST_DATABASE_URL",
    "  $env:SHARD_B_URL_DIRECT = $env:LOADTEST_DATABASE_URL",
    "  $env:DB_POOL_MAX = \"10\"",
    "  $env:CACHE_ENABLED = \"false\"   # use true for the cached run",
    "  $env:LOG_POOL_STATS = \"true\"",
    '  $env:LOG_DB_QUERY_COUNT = "true"',
    "  $env:TRUST_PROXY_HOPS = \"1\"",
    "  npm --prefix server run start",
    "",
    "Seed activity and one login user per VU (run from the server folder):",
    "",
    "  Push-Location server",
    "  npm exec tsx scripts/seed-activity.ts -- --team <TEAM_ID>",
    "  npm exec tsx scripts/seed-feed-users.ts -- --team <TEAM_ID> --count 200 --prefix feedlocal",
    "  Pop-Location",
    "",
    "The load-test report must state that the local loadtest PostgreSQL database was used.",
    "",
  ].join("\n"),
);
