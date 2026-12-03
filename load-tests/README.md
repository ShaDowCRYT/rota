# Rota Load Tests

The feed test uses one login per virtual user. This matters because the activity
feed is rate limited to 60 requests per 900s per user; one shared token makes every
VU after the first 60 fail with `429`.

## Prerequisites

- [k6](https://k6.io/docs/get-started/installation/) installed locally.
- Docker Desktop running.
- Node.js and the server dependencies installed (`npm --prefix server install`).

## 1. Start Redis and the local load-test database

```powershell
docker compose up -d redis
docker compose --profile loadtest up -d loadtest-db
```

The load-test database is a throwaway PostgreSQL 17 instance on
`127.0.0.1:5433/rota_loadtest`. It is only for load tests. The password is in
`docker-compose.yml` and is not a production secret.

## 2. Run migrations on the local load-test database

```powershell
$loadtestAuth = "rota_loadtest:rota_local_loadtest_only"
$env:LOADTEST_DATABASE_URL = "postgres://$loadtestAuth@127.0.0.1:5433/rota_loadtest"
node scripts/loadtest-db.mjs
```

The script refuses non-local hosts. It prints the environment commands for the next
step.

## 3. Start the server against the local database

Build first, then set the environment in the same PowerShell session:

```powershell
npm --prefix server run build

$env:DATABASE_URL = $env:LOADTEST_DATABASE_URL
$env:DATABASE_URL_DIRECT = $env:LOADTEST_DATABASE_URL
$env:DATABASE_READ_URL = $env:LOADTEST_DATABASE_URL
$env:SHARD_B_URL = $env:LOADTEST_DATABASE_URL
$env:SHARD_B_URL_DIRECT = $env:LOADTEST_DATABASE_URL
$env:DB_POOL_MAX = "10"
$env:CACHE_ENABLED = "false"   # true for the cached run
$env:LOG_POOL_STATS = "true"
$env:LOG_DB_QUERY_COUNT = "true"
$env:TRUST_PROXY_HOPS = "1"
$env:PORT = "3001"
npm --prefix server run start
```

PowerShell note: `$env:NAME = ""` removes the variable instead of setting it to an
empty string. If a variable is removed, `dotenv` can load the value from `.env`
(which may point at the remote database). Set every database URL to the local value,
as shown above, rather than deleting it.

`TRUST_PROXY_HOPS=1` is required so the setup logins can send a unique
`X-Forwarded-For` header and avoid the login IP limit of 10 per 900s.

## 4. Create a test team and seed it

Create one test user and one team through the app or API. Put the team ID in
`$env:TEAM_ID` and the user's password in `$env:PASSWORD`.

Then seed activity and 200 team members that share the owner's password:

```powershell
Push-Location server
npm exec tsx scripts/seed-activity.ts -- --team $env:TEAM_ID
npm exec tsx scripts/seed-feed-users.ts -- --team $env:TEAM_ID --count 200 --prefix feedlocal
Pop-Location
```

`seed-activity.ts` adds 10,000 events to the target team and 5 throwaway `seed-*`
teams. `seed-feed-users.ts` creates `feedlocal-1@example.invalid` through
`feedlocal-200@example.invalid` as staff members with the owner's password hash.

## 5. Run the test

```powershell
$env:BASE_URL = "http://127.0.0.1:3001"
$env:EMAIL_PREFIX = "feedlocal"
$env:USER_COUNT = "200"
$env:VUS = "200"
$env:HOLD = "30s"
$env:THINK_MIN = "1"
$env:THINK_MAX = "3"
$env:RUN_NAME = "local-cache-off-200vu"

k6 run load-tests/feed-200vu.js
```

For the cached run, restart the server with `CACHE_ENABLED=true`, clear the old
per-user activity limit keys, then use `RUN_NAME = "local-cache-on-200vu"`.

The script never fails the k6 process. It prints MET / NOT MET targets in the
summary and writes `load-tests/results/<RUN_NAME>.json`. `setup_data` is redacted so
access tokens are never written to disk.

## Run both runs with the helper

```powershell
.\load-tests\run.ps1
```

The helper pauses between runs so you can restart the server with cache off and then
cache on. It sets `RUN_NAME` automatically.

## Environment notes

- The measured run uses the local load-test PostgreSQL database, local Docker Redis,
  and a local Node.js server.
- The earlier hotspot-to-Neon numbers are kept in `results/first-attempt-*.json` and
  in `REPORT.template.md`. They are not directly comparable because the database was
  remote.
- The free Render plan (0.1 CPU) is not used for load testing because CPU throttling
  skews latency.
