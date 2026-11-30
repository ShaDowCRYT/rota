import { describe, expect, it } from "vitest";

import type { NotificationQueue } from "../../jobs/pushQueueAdapter.js";
import { createFakePushQueue } from "../../jobs/pushQueueAdapter.js";
import type { ActivityService } from "../activity/types.js";
import {
  fakeExecutor,
  unusedActivityService,
} from "../../test/helpers.js";
import { createNotificationEnqueuer, NotificationCollector } from "./enqueue.js";
import type { NotificationEnqueuer } from "./enqueue.js";

describe("notification enqueue", () => {
  it("waits for flush before enqueueing a recorded event", async () => {
    const calls: [string, string][] = [];
    const enqueuer: NotificationEnqueuer = {
      async enqueueNotification(eventId, teamId) {
        calls.push([eventId, teamId]);
      },
    };
    const activity: ActivityService = {
      ...unusedActivityService,
      async record() {
        return "event-42";
      },
    };
    const collector = new NotificationCollector(enqueuer);

    await collector.record(activity, fakeExecutor, {
      teamId: "team-1",
      type: "shift_created",
      actorId: "owner",
      payload: { assigneeId: "staff" },
    });
    expect(calls).toHaveLength(0);

    await collector.flush();
    expect(calls).toEqual([["event-42", "team-1"]]);

    await collector.flush();
    expect(calls).toHaveLength(1);
  });

  it("swallows queue failures so the original write still succeeds", async () => {
    const base = createFakePushQueue();
    const queue: NotificationQueue = {
      ...base,
      async enqueueEvent() {
        throw new Error("queue unavailable");
      },
    };

    await expect(
      createNotificationEnqueuer(queue).enqueueNotification("event-1", "team-1"),
    ).resolves.toBeUndefined();
  });

  it("tolerates a missing queue", async () => {
    await expect(
      createNotificationEnqueuer(undefined).enqueueNotification("event-1", "team-1"),
    ).resolves.toBeUndefined();
  });
});
