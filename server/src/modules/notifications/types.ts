export interface NotifyJobData {
  kind: "notify";
  eventId: string;
  teamId: string;
}

export interface NotifyUserJobData {
  kind: "notify-user";
  eventId: string;
  teamId: string;
  userId: string;
}

export interface ReceiptsJobData {
  kind: "receipts";
  ticketIds: string[];
  deviceIdsByTicket: Record<string, string>;
}

export type PushJobData = NotifyJobData | NotifyUserJobData | ReceiptsJobData;

export type NotificationGroup = "shift_changes" | "swaps" | "billing";

export type NotificationRole = "owner" | "manager" | "staff";

export interface NotificationMember {
  userId: string;
  role: NotificationRole;
}

export interface NotificationEvent {
  id: string;
  type: string;
  actorId: string;
  payload: Record<string, unknown>;
}

export interface NotificationLogRepository {
  has(eventId: string, userId: string): Promise<boolean>;
  mark(eventId: string, userId: string): Promise<void>;
}
