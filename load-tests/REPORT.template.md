# Activity Feed Load Test Report (200 VUs)

## Summary (after the fix)

Local PostgreSQL, 200 virtual users, one logged-in test user per VU.

| Metric | Cache Off (`CACHE_ENABLED=false`) | Cache On (`CACHE_ENABLED=true`) |
| --- | --- | --- |
| p50 latency (ms) | 37.3 | 13.3 |
| p95 latency (ms) | 73.0 | 44.0 |
| p99 latency (ms) | 132.9 | 60.5 |
| Requests / sec | 68.0 | 69.2 |
| Feed iterations / sec | 64.7 | 66.0 |
| Error rate (%) | 0.00 | 0.00 |
| Peak VUs | 200 | 200 |
| Activity responses | 4,018 | 4,082 |
| Pool peak / waiting | 10 / 0 | 10 / 0 |

`Requests / sec` is k6 `http_reqs`, which includes the 200 setup logins and one setup
cursor request. `Feed iterations / sec` counts only the measured activity feed requests.

## Thresholds

- `http_req_failed < 1%`
- `http_req_duration p(95) < 500ms`

The thresholds are informational in `feed-200vu.js`; the script prints MET / NOT MET
in the summary but never exits non-zero because a failed k6 threshold skips
`handleSummary`.

## First attempt (remote Neon, before the fix)

This was the original measurement through a mobile hotspot to Neon PostgreSQL in
Frankfurt. It is kept as history; it is not directly comparable to the local numbers
above.

| Run | VUs | Failed | Avg latency | Median | Max |
| --- | --- | --- | --- | --- | --- |
| Cache off | 200 | 99.91% (1,172 / 1,173) | 8.97s | 9.81s | 15.1s |
| Cache on | 200 | 99.94% | 5.79s | - | 8.56s |
| Small check | 5 | 14.08% (10 / 71) | - | - | - |

Checks passed 60 / 60 in the small run, so the failures were not bad responses; they
were connection/queue timeouts.

### Root causes

1. All VUs shared one login token. The activity feed limit is 60 requests per 900s
   per user, so every VU after the first 60 received `429`.
2. The rate-limit middleware ran after the auth-user and membership database lookups.
   Every rejected `429` still spent 2 database queries per request.
3. With 200 VUs and `DB_POOL_MAX=10`, those useless queries filled the pool. Requests
   waited past `connectionTimeoutMillis` (10s) and failed.
4. Cache could not help because the rejected requests never reached the feed service.

## Local reproduction (before the fix)

The same bug reproduced against local PostgreSQL with one shared token:

- 20 VUs, 20s hold, local DB: 61 successes (60 feed + 1 login), 1,419 responses were
  `429`, `http_req_failed` was 95.87%.
- Every successful feed request used 3 to 4 DB queries.
- Every `429` still used 2 DB queries before being rejected.

This proved the main problem was application ordering and token reuse, not the
hotspot or Neon latency.

## What changed

- `requireAccessToken` verifies the JWT first and sets `req.auth.userId`.
- The activity route order is now: verify token -> rate limit -> load auth user ->
  check team role. A `429` now costs **zero** database queries.
- The activity limit key uses the verified user ID: `rl:activity:user:<userId>`.
- `feed-200vu.js` logs in one user per VU during `setup()` (unique `X-Forwarded-For`
  per login, with `TRUST_PROXY_HOPS=1`) and distributes tokens by `__VU`.
- Local load testing uses a throwaway PostgreSQL 17 database in Docker.

## Database evidence

Server logs counted `dbQueries` per activity request after the fix:

| Run | Activity responses | DB queries per response |
| --- | --- | --- |
| Cache off | 4,018 | 3 for every response (auth user, membership, feed list) |
| Cache on | 3,240 page-1 responses | 2 (auth user, membership; feed list served from cache) |
| Cache on | 842 cursor responses | 3 (cursor pages deliberately bypass cache) |

No `429` appeared in either run. The pool reached 10 open connections but never had a
waiting request (`waitingCount=0`), so the previous queue timeout disappeared.

## Environment and limits

- Windows PC, local Node.js server on `127.0.0.1:3001`.
- PostgreSQL 17 in Docker on `127.0.0.1:5433/rota_loadtest` (both primary and shard
  point at this single local database; it is a load-test database, not production).
- Local Docker Redis on `127.0.0.1:6379`.
- Target team had 10,000 seeded activity events. The seed script also creates 5
  throwaway `seed-*` teams; those are irrelevant to the measured team.
- `DB_POOL_MAX=10`, `TRUST_PROXY_HOPS=1`, `LOG_POOL_STATS=true`,
  `LOG_DB_QUERY_COUNT=true`.
- These numbers measure this PC and Docker setup, not production capacity.

## How to reproduce

See `load-tests/README.md`. Results are written to
`load-tests/results/<RUN_NAME>.json`; `setup_data` is redacted so tokens are never
saved.
