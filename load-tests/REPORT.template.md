# Activity Feed Load Test Report (200 VUs)

## Summary

| Metric | Cache Off (`CACHE_ENABLED=false`) | Cache On (`CACHE_ENABLED=true`) |
| --- | --- | --- |
| p50 latency (ms) | _pending_ | _pending_ |
| p95 latency (ms) | _pending_ | _pending_ |
| p99 latency (ms) | _pending_ | _pending_ |
| Requests / sec | _pending_ | _pending_ |
| Error rate (%) | _pending_ | _pending_ |
| Peak VUs | _pending_ | _pending_ |

## Thresholds

- `http_req_failed < 1%`
- `http_req_duration p(95) < 500ms` (chosen to accommodate local PC -> mobile hotspot -> Neon Frankfurt round-trip latency on cache misses and cursor pages).

## Environment and limits

- Local Node.js server running on PC through a mobile hotspot to Neon PostgreSQL in Frankfurt and local Docker Redis.
- The free Render plan was not used because of its 0.1 CPU limit.
- These numbers measure this specific local/hotspot setup, not production capacity.
