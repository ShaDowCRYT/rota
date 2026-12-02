# Rota Load Tests

## Prerequisites

- [k6](https://k6.io/docs/get-started/installation/) installed locally.
- Local Docker Redis running (`docker compose up -d`).
- Server built (`npm --prefix server run build`) and ready to run locally.

## 1. Seed activity events for a test team

```powershell
npm --prefix server exec tsx scripts/seed-activity.ts -- --team <TEAM_ID>
```

## 2. Set k6 environment variables

Set these in your PowerShell session (never commit or print credentials):

```powershell
$env:BASE_URL = "http://127.0.0.1:3000"
$env:EMAIL = "<your-test-user-email>"
$env:PASSWORD = "<your-test-user-password>"
$env:TEAM_ID = "<TEAM_ID>"
```

## 3. Run before/after comparison

```powershell
.\load-tests\run.ps1
```

The runner pauses between runs so you can restart the server with `CACHE_ENABLED=false` for `results/cache-off.json` and `CACHE_ENABLED=true` for `results/cache-on.json`.

## Environment notes

- Tests run against the local Node.js server on PC through a mobile hotspot to Neon PostgreSQL (Frankfurt) and local Docker Redis.
- The free Render plan (0.1 CPU) is not used for load testing because CPU throttling skews latency.
