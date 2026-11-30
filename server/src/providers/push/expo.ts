import { z } from "zod";

import {
  DEVICE_NOT_REGISTERED,
  type PushProvider,
  type PushReceiptResult,
  type PushTicketResult,
} from "./types.js";

const SEND_URL = "https://exp.host/--/api/v2/push/send";
const RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const TIMEOUT_MS = 10_000;
export const MAX_MESSAGES_PER_REQUEST = 100;
export const MAX_RECEIPTS_PER_REQUEST = 1_000;

const ticketSchema = z.object({
  status: z.enum(["ok", "error"]),
  id: z.string().optional(),
  details: z.object({ error: z.string().optional() }).optional(),
});

const sendResponseSchema = z.object({
  data: z.array(ticketSchema).optional(),
  errors: z.array(z.object({ code: z.string().optional() })).optional(),
});

const receiptSchema = z.object({
  status: z.enum(["ok", "error"]),
  details: z.object({ error: z.string().optional() }).optional(),
});

const receiptsResponseSchema = z.object({
  data: z.record(z.string(), receiptSchema).optional(),
  errors: z.array(z.object({ code: z.string().optional() })).optional(),
});

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push([...items.slice(index, index + size)]);
  }
  return result;
}

async function postJson(url: string, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Expo push request failed with HTTP ${response.status}`);
  }

  return response.json();
}

export function createExpoPushProvider(): PushProvider {
  return {
    async send(messages) {
      const results: PushTicketResult[] = [];

      for (const batch of chunks(messages, MAX_MESSAGES_PER_REQUEST)) {
        const offset = results.length;
        const parsed = sendResponseSchema.safeParse(await postJson(SEND_URL, batch));
        if (!parsed.success || (parsed.data.errors?.length ?? 0) > 0) {
          throw new Error("Expo push request failed");
        }
        const tickets = parsed.data.data ?? [];
        if (tickets.length !== batch.length) {
          throw new Error("Expo push ticket count mismatch");
        }

        tickets.forEach((ticket, index) => {
          results.push({
            index: offset + index,
            status: ticket.status,
            ticketId: ticket.id,
            error: ticket.details?.error,
          });
        });
      }

      return results;
    },

    async getReceipts(ticketIds) {
      const receipts: Record<string, PushReceiptResult> = {};

      for (const batch of chunks(ticketIds, MAX_RECEIPTS_PER_REQUEST)) {
        const parsed = receiptsResponseSchema.safeParse(
          await postJson(RECEIPTS_URL, { ids: batch }),
        );
        if (!parsed.success || (parsed.data.errors?.length ?? 0) > 0) {
          throw new Error("Expo receipts request failed");
        }

        for (const [ticketId, receipt] of Object.entries(parsed.data.data ?? {})) {
          receipts[ticketId] = {
            status: receipt.status,
            error:
              receipt.details?.error === DEVICE_NOT_REGISTERED
                ? DEVICE_NOT_REGISTERED
                : undefined,
          };
        }
      }

      return receipts;
    },
  };
}
