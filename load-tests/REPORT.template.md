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

## Analysis

### 1. What did the first attempt fail on, and what was the real cause?

The first attempt looked like a network failure: 99.91% of requests failed, average
latency was 8.97s, and the maximum was 15.1s against Neon in Frankfurt over a mobile
hotspot. That was the symptom, not the cause. The same code reproduced the failure
locally with 20 VUs against local PostgreSQL: 1,419 of 1,480 responses were `429`, and
`http_req_failed` was 95.87%. The hotspot and Neon cannot explain a failure that happens
on localhost.

The real cause was two application mistakes that amplified each other:

- Every VU shared one login token. The feed allows 60 requests per 900s per user, so
  every request after the first 60 was rejected with `429`.
- The rate limiter ran after the auth-user and membership database lookups. A rejected
  request still paid for 2 database queries.
- With 200 VUs and `DB_POOL_MAX=10`, those useless queries exhausted the pool. Requests
  then waited past `connectionTimeoutMillis` (10s) and failed. Cache could not help
  because a rejected `429` never reached the feed service.

So the system was not slow at reading the feed. It was spending the database pool on
requests it had already decided to reject. The fix was ordering and identity, not
infrastructure: verify the JWT first, rate-limit on the verified user ID before any
database lookup, then load the user and role. Each VU also gets its own login.

### 2. What did the cache change, and why only page 1?

The cache cut latency roughly in half at every percentile: p50 37.3 -> 13.3ms,
p95 73.0 -> 44.0ms, p99 132.9 -> 60.5ms. It removed the activity query from page-1
responses, taking them from 3 database queries to 2. The auth-user and membership
checks still run; only the feed list is served from Redis. Cursor pages stayed at 3
queries because they deliberately bypass the cache.

Only page 1 is cacheable because it is the same object for every user on a team: "the
latest 20 (or 50) events." That gives one bounded key per team and limit. A cursor page
is defined by an arbitrary position, and its `nextCursor` moves as new events are
written. Caching every cursor would create unbounded keys and could serve a page that no
longer matches its cursor. The first page is also invalidated after new activity commits
and expires after 15s, which bounds staleness on the one page that is shared.

### 3. Why are the throughput numbers equal?

Because this is a closed-loop test, not a measure of maximum server capacity. k6 holds
exactly 200 VUs, and each VU sleeps 1-3s between requests, so the request rate is set by
latency plus think time, not by how fast the server can work. The measured iteration
duration was about 2.0s on both runs, which caps steady-state throughput near
`200 / 2.0s = 100 requests/s`. The full-run average is lower (68-69 requests/s) because
it includes 10s ramp-up, 10s ramp-down, and the setup logins.

Cutting a request from 42ms to 19ms changes a 2,000ms loop by about 1%, so throughput
barely moves. The cache made each request cheaper and faster, but it did not add users
or remove think time. The unexpected lesson: a cache can halve tail latency and still
move throughput almost not at all when the test is closed-loop, because the test is
measuring its own think time, not the server's ceiling.

To show a throughput gain, the test needs to be open-loop (constant-arrival-rate) or use
many more VUs / near-zero think time, so the server becomes the limit.

### 4. What would you test next?

- Open-model or higher-load run: constant-arrival-rate or 500+ VUs with low think time,
  until p95 crosses 500ms or the pool reports waiting requests. That finds the real
  ceiling and whether cache-on raises it.
- Longer soak: 30+ minutes, to catch 15s feed expiry and invalidation under concurrent
  writes, plus Redis memory and connection behaviour.
- Cache correctness under writes: read the feed while new activity is written, and check
  read-your-writes, invalidation, and the 5s primary-read window.
- Cursor-heavy workload: the measured mix is about 20% cursor pages, which are uncached.
  A deeper-page mix would expose the cost of the uncached path.
- Failure modes: stop Redis mid-run (the cache should fail open to the database), and
  test pool sizing and Redis latency, since those are the likely next bottlenecks.
- Production-like environment: repeat on a paid instance (not the free 0.1 CPU plan) with
  the real read replica and both shards. This run pointed primary, replica, and shard at
  one local database.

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
