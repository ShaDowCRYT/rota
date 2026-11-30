# 0031: Push job ID format

## Status

Accepted

## Date

2026-11-30

## Context

The push queue uses deterministic BullMQ job IDs so one activity event is announced once and one user is notified once for an event. The first format used `notify:<eventId>`, `notify:<eventId>:<userId>`, and `receipts:<uuid>`. The real proof run showed that BullMQ rejects custom job IDs containing `:`.

## Decision

- Use `notify-<eventId>` for event announcements.
- Use `notify-<eventId>-<userId>` for delayed per-user announcements.
- Use `receipts-<uuid>` for receipt checks.
- Keep these IDs deterministic for deduplication and change the fake queue to match.

## Why

Hyphens satisfy BullMQ custom ID rules and keep the same deduplication behavior. The change stays inside the push queue adapter, so services and workers do not need to know the ID format.

## Consequences

- Existing queued jobs with colon IDs cannot exist because BullMQ rejected them before creation.
- `docs/ARCHITECTURE.md` records the accepted format.
- No package or locked architecture choice changes.
