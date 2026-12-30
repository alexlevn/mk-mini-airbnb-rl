import { z } from "zod";

export const NOTIFICATION_TYPES = [
  "booking_requested",
  "booking_confirmed",
  "booking_declined",
  "booking_cancelled",
  "booking_expired",
  "booking_completed",
  "new_message",
  "new_review",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_REFERENCE_TYPES = [
  "booking",
  "conversation",
  "listing",
] as const;

export type NotificationReferenceType =
  (typeof NOTIFICATION_REFERENCE_TYPES)[number];

export const NOTIFICATION_TARGET_ROLES = ["guest", "host"] as const;

export type NotificationTargetRole = (typeof NOTIFICATION_TARGET_ROLES)[number];

export const MAX_NOTIFICATION_TITLE_LENGTH = 160;
export const MAX_NOTIFICATION_BODY_LENGTH = 500;
export const DEFAULT_NOTIFICATIONS_LIMIT = 50;
export const MAX_NOTIFICATIONS_LIMIT = 100;
export const NOTIFICATION_POLL_INTERVAL_MS = 5_000;

const STRICT_INT_RE = /^-?\d+$/;

export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES, {
  errorMap: () => ({
    message:
      "Notification type must be booking_requested, booking_confirmed, booking_declined, booking_cancelled, booking_expired, booking_completed, new_message, or new_review.",
  }),
});

export const notificationReferenceTypeSchema = z.enum(
  NOTIFICATION_REFERENCE_TYPES,
  {
    errorMap: () => ({
      message:
        "Notification reference type must be booking, conversation, or listing.",
    }),
  },
);

export const notificationTargetRoleSchema = z.enum(NOTIFICATION_TARGET_ROLES, {
  errorMap: () => ({
    message: "Notification target role must be guest or host.",
  }),
});

export const notificationIdParamSchema = z
  .string()
  .uuid("Invalid notification identifier.");

const unreadOnlyQuerySchema = z
  .enum(["true", "false"], {
    errorMap: () => ({
      message: "unread_only must be true or false.",
    }),
  })
  .optional()
  .transform((value) => value === "true");

// Strict integer parser avoids z.coerce.number() turning "", null, or decimals into bogus values.
const limitQuerySchema = z
  .string({
    invalid_type_error: `Limit must be an integer between 1 and ${MAX_NOTIFICATIONS_LIMIT}.`,
  })
  .optional()
  .transform((raw, ctx): number => {
    if (raw === undefined) {
      return DEFAULT_NOTIFICATIONS_LIMIT;
    }

    const trimmed = raw.trim();
    if (!STRICT_INT_RE.test(trimmed)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Limit must be an integer between 1 and ${MAX_NOTIFICATIONS_LIMIT}.`,
      });
      return z.NEVER;
    }

    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_NOTIFICATIONS_LIMIT) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Limit must be an integer between 1 and ${MAX_NOTIFICATIONS_LIMIT}.`,
      });
      return z.NEVER;
    }

    return parsed;
  });

export const listNotificationsQuerySchema = z.object({
  unread_only: unreadOnlyQuerySchema,
  limit: limitQuerySchema,
});

export type ListNotificationsQueryInput = z.infer<
  typeof listNotificationsQuerySchema
>;

// Normalize newlines/whitespace and clamp text to DB CHECK bounds (160/500) without NUL bytes.
export function truncateNotificationText(
  value: string,
  maxLength: number,
): string {
  if (!Number.isSafeInteger(maxLength) || maxLength < 1) {
    throw new RangeError("maxLength must be a positive safe integer.");
  }

  const normalized = value.replaceAll("\0", "").replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  if (maxLength <= 3) {
    let shortSlice = normalized.slice(0, maxLength);
    const lastShortCode = shortSlice.charCodeAt(shortSlice.length - 1);
    if (lastShortCode >= 0xd800 && lastShortCode <= 0xdbff) {
      shortSlice = shortSlice.slice(0, -1);
    }
    return shortSlice;
  }

  // Avoid splitting a UTF-16 surrogate pair (e.g. emoji) at the truncation boundary.
  let sliced = normalized.slice(0, maxLength - 3);
  const lastCode = sliced.charCodeAt(sliced.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    sliced = sliced.slice(0, -1);
  }
  sliced = sliced.trimEnd();
  return `${sliced}...`;
}
