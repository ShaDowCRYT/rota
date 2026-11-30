import { describe, expect, it } from "vitest";

import { deepLinkFor, notificationGroupFor, recipientsForEvent } from "./recipients.js";
import type { NotificationMember } from "./types.js";

const members: NotificationMember[] = [
  { userId: "owner", role: "owner" },
  { userId: "manager", role: "manager" },
  { userId: "requester", role: "staff" },
  { userId: "target", role: "staff" },
];

describe("notification recipients", () => {
  it("notifies the assignee for a shift event", () => {
    expect(
      recipientsForEvent(
        { type: "shift_created", actorId: "owner", payload: { assigneeId: "target" } },
        members,
      ),
    ).toEqual(["target"]);
  });

  it("notifies owners, managers, and the target for a swap request, but not the actor", () => {
    expect(
      recipientsForEvent(
        { type: "swap_requested", actorId: "owner", payload: { targetId: "target" } },
        members,
      ),
    ).toEqual(["manager", "target"]);
  });

  it("notifies the requester and new assignee for an approved swap", () => {
    expect(
      recipientsForEvent(
        {
          type: "swap_approved",
          actorId: "manager",
          payload: { requesterId: "requester", assigneeId: "target" },
        },
        members,
      ),
    ).toEqual(["requester", "target"]);
  });

  it("notifies only owners for billing events", () => {
    expect(
      recipientsForEvent(
        { type: "billing_payment_failed", actorId: "owner", payload: {} },
        members,
      ),
    ).toEqual(["owner"]);
  });

  it("maps event types to groups and deep links", () => {
    expect(notificationGroupFor("shift_updated")).toBe("shift_changes");
    expect(notificationGroupFor("swap_approved")).toBe("swaps");
    expect(notificationGroupFor("billing_renewal_due")).toBe("billing");
    expect(deepLinkFor("shift_created", "team-1")).toBe("rota://team/team-1/schedule");
    expect(deepLinkFor("swap_requested", "team-1")).toBe("rota://team/team-1/swaps");
    expect(deepLinkFor("billing_access_restricted", "team-1")).toBe("rota://billing");
  });
});
