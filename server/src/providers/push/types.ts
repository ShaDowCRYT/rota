export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
  sound: "default";
  channelId: "default";
}

export interface PushTicketResult {
  index: number;
  status: "ok" | "error";
  ticketId?: string;
  error?: string;
}

export interface PushReceiptResult {
  status: "ok" | "error";
  error?: string;
}

export interface PushProvider {
  send(messages: readonly PushMessage[]): Promise<PushTicketResult[]>;
  getReceipts(ticketIds: readonly string[]): Promise<Record<string, PushReceiptResult>>;
}

export const DEVICE_NOT_REGISTERED = "DeviceNotRegistered";
