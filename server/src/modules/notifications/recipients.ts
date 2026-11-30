import type {
  NotificationEvent,
  NotificationGroup,
  NotificationMember,
} from "./types.js";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function asId(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function notificationGroupFor(type: string): NotificationGroup | undefined {
  if (type.startsWith("shift_")) return "shift_changes";
  if (type.startsWith("swap_")) return "swaps";
  if (type.startsWith("billing_")) return "billing";
  return undefined;
}

export function isUrgentEvent(type: string): boolean {
  return type === "billing_access_restricted";
}

export function deepLinkFor(type: string, teamId: string): string {
  if (type.startsWith("shift_")) return `rota://team/${teamId}/schedule`;
  if (type.startsWith("swap_")) return `rota://team/${teamId}/swaps`;
  return "rota://billing";
}

export function recipientsForEvent(
  event: Pick<NotificationEvent, "type" | "actorId" | "payload">,
  members: readonly NotificationMember[],
): string[] {
  const payload = asRecord(event.payload);
  const owners = members
    .filter((member) => member.role === "owner")
    .map((member) => member.userId);
  const managers = members
    .filter((member) => member.role === "manager")
    .map((member) => member.userId);

  let candidates: (string | undefined)[] = [];
  if (event.type.startsWith("shift_")) {
    candidates = [asId(payload.assigneeId)];
  } else if (event.type === "swap_requested") {
    candidates = [...owners, ...managers, asId(payload.targetId)];
  } else if (
    event.type === "swap_approved" ||
    event.type === "swap_rejected" ||
    event.type === "swap_cancelled"
  ) {
    candidates = [
      asId(payload.requesterId),
      ...(event.type === "swap_approved"
        ? [asId(payload.assigneeId) ?? asId(payload.targetId)]
        : []),
    ];
  } else if (event.type.startsWith("billing_")) {
    candidates = [...owners];
  }

  const isBilling = event.type.startsWith("billing_");
  const recipients = candidates.filter(
    (id): id is string =>
      id !== undefined && (isBilling || id !== event.actorId),
  );
  return [...new Set(recipients)];
}
