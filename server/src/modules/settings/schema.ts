import { z } from "zod";

export function isIanaTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const minuteSchema = z.number().int().min(0).max(1439);

export const patchSettingsSchema = z
  .object({
    quietEnabled: z.boolean().optional(),
    quietStartMin: minuteSchema.optional(),
    quietEndMin: minuteSchema.optional(),
    timeZone: z
      .string()
      .trim()
      .min(1)
      .refine(isIanaTimeZone, "Invalid time zone")
      .optional(),
    notifTypes: z
      .object({
        shift_changes: z.boolean().optional(),
        swaps: z.boolean().optional(),
        billing: z.boolean().optional(),
      })
      .strict()
      .optional(),
    language: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/)
      .optional(),
    theme: z.enum(["light", "dark", "system"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Empty patch");
