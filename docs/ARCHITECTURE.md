# Rota Architecture

## Settings sync (SET-1, SET-3, SET-4, SET-5)

`settings` is a global table keyed by `user_id`. The server is the single source of truth. The app reads settings on open and foreground return; there is no real-time settings channel.

Each changed field also has a server-set timestamp in `field_updated_at`. The server sets `updated_at`. The latest server write wins.

Known weakness: an offline device can hold an older local change. If it sends that change after a newer one from another device, the older value can overwrite the newer one. Device clocks are not trusted; only server timestamps count. This is the documented trade-off required by SET-3.

## Push notification pipeline (PUSH-1 to PUSH-6)

1. A shift, swap, or billing write happens inside a shard transaction.
2. The service records an activity event and keeps its returned event ID in a `NotificationCollector`.
3. After the transaction commits, the collector asks the BullMQ queue to enqueue `notify-<eventId>`. BullMQ custom IDs cannot contain `:`. A queue failure is logged and does not fail the original request.
4. The `push-notifications` worker loads the event and recipients. Recipients come from the activity payload and team membership roles; the actor is excluded.
5. The worker loads each recipient's settings. Muted notification groups send nothing. Non-urgent events during quiet hours are delayed until quiet hours end. `billing_access_restricted` is urgent and is not delayed.
6. The Expo adapter sends Android push messages in batches of 100. Only `providers/push/expo.ts` knows the Expo response shape.
7. `notification_log` stores one processed `(event_id, user_id)` pair, so retries and duplicate events do not send the same notification twice. This table is global because the event ID is only an opaque UUID from a shard table.
8. A `receipts` job checks Expo receipts after 15 minutes. Receipt IDs are sent in batches of 1000. If Expo reports `DeviceNotRegistered`, the device row is deleted.
9. Tokens are never logged and never included in error messages. Requests are rate-limited with Redis.
