import { z } from "zod";
import {
  extractFieldErrors,
  type AuthApiResult,
  type AuthRequestOptions,
} from "@/lib/api/auth";
import {
  DEFAULT_API_BASE_URL,
  apiErrorEnvelopeSchema,
  isAbortError,
  normalizeApiBaseUrl,
} from "@/lib/api/health";
import type {
  MarkAllNotificationsReadResponse,
  MarkNotificationReadResponse,
  NotificationItem,
  NotificationReferenceType,
  NotificationTargetRole,
  NotificationType,
  NotificationsListResponse,
  UnreadNotificationCountResponse,
} from "@/types/api";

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

export const NOTIFICATION_REFERENCE_TYPES = [
  "booking",
  "conversation",
  "listing",
] as const;

export const NOTIFICATION_TARGET_ROLES = ["guest", "host"] as const;

export const MAX_NOTIFICATION_TITLE_LENGTH = 160;
export const MAX_NOTIFICATION_BODY_LENGTH = 500;
export const DEFAULT_NOTIFICATIONS_LIMIT = 50;
export const MAX_NOTIFICATIONS_LIMIT = 100;
export const MAX_NOTIFICATION_BADGE_COUNT = 99;
export const NOTIFICATION_POLL_INTERVAL_MS = 5_000;
export const NOTIFICATIONS_UPDATED_EVENT = "mini-airbnb:notifications-updated";

export const NOTIFICATION_TYPE_LABELS: Readonly<
  Record<NotificationType, string>
> = {
  booking_requested: "Booking request",
  booking_confirmed: "Booking confirmed",
  booking_declined: "Booking declined",
  booking_cancelled: "Booking cancelled",
  booking_expired: "Request expired",
  booking_completed: "Stay completed",
  new_message: "New message",
  new_review: "New review",
};

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const safeNonNegativeIntSchema = z
  .number()
  .int()
  .min(0)
  .refine((value) => Number.isSafeInteger(value), "Value must be a safe integer.");

export const notificationTypeSchema: z.ZodType<NotificationType> =
  z.enum(NOTIFICATION_TYPES);

export const notificationReferenceTypeSchema: z.ZodType<NotificationReferenceType> =
  z.enum(NOTIFICATION_REFERENCE_TYPES);

export const notificationTargetRoleSchema: z.ZodType<NotificationTargetRole> =
  z.enum(NOTIFICATION_TARGET_ROLES);

// Strict notification schema rejects any unexpected or private fields if ever leaked.
export const notificationItemSchema: z.ZodType<NotificationItem> = z
  .object({
    id: z.string().uuid(),
    user_id: z.string().uuid(),
    type: notificationTypeSchema,
    title: z.string().min(1).max(MAX_NOTIFICATION_TITLE_LENGTH),
    body: z.string().min(1).max(MAX_NOTIFICATION_BODY_LENGTH),
    reference_type: notificationReferenceTypeSchema,
    reference_id: z.string().uuid(),
    target_role: notificationTargetRoleSchema.nullable(),
    read_at: z.string().datetime().nullable(),
    created_at: z.string().datetime(),
  })
  .strict();

export const notificationsListResponseSchema: z.ZodType<NotificationsListResponse> =
  z
    .object({
      notifications: z.array(notificationItemSchema),
      unread_count: safeNonNegativeIntSchema,
    })
    .strict();

export const unreadNotificationCountResponseSchema: z.ZodType<UnreadNotificationCountResponse> =
  z
    .object({
      unread_count: safeNonNegativeIntSchema,
    })
    .strict();

export const markNotificationReadResponseSchema: z.ZodType<MarkNotificationReadResponse> =
  z
    .object({
      notification: notificationItemSchema,
      unread_count: safeNonNegativeIntSchema,
    })
    .strict();

export const markAllNotificationsReadResponseSchema: z.ZodType<MarkAllNotificationsReadResponse> =
  z
    .object({
      marked_count: safeNonNegativeIntSchema,
      unread_count: safeNonNegativeIntSchema,
      read_at: z.string().datetime(),
    })
    .strict();

export type NotificationApiResult<T> = AuthApiResult<T>;
export type NotificationRequestOptions = AuthRequestOptions;

export interface FetchNotificationsOptions extends NotificationRequestOptions {
  unreadOnly?: boolean;
  limit?: number;
}

export interface NotificationsUpdatedEventDetail {
  unreadCount: number;
}

export function formatNotificationBadgeCount(
  unreadCount: number,
): string | null {
  if (!Number.isFinite(unreadCount)) {
    return null;
  }

  const normalized = Math.floor(unreadCount);
  if (normalized <= 0) {
    return null;
  }

  if (normalized > MAX_NOTIFICATION_BADGE_COUNT) {
    return `${MAX_NOTIFICATION_BADGE_COUNT}+`;
  }

  return String(normalized);
}

export function getNotificationTargetHref(
  notification: Pick<
    NotificationItem,
    "reference_type" | "reference_id" | "target_role"
  >,
): string {
  const encodedId = encodeURIComponent(notification.reference_id);

  switch (notification.reference_type) {
    case "conversation":
      return `/inbox/${encodedId}`;
    case "booking":
      if (notification.target_role === "host") {
        return `/host/bookings?booking=${encodedId}`;
      }
      return `/trips/${encodedId}`;
    case "listing":
      return `/listings/${encodedId}`;
  }
}

export function dispatchNotificationsUpdated(unreadCount: number): void {
  // Guard against SSR where window/CustomEvent are unavailable.
  if (
    typeof window === "undefined" ||
    typeof window.dispatchEvent !== "function" ||
    typeof CustomEvent === "undefined"
  ) {
    return;
  }

  const normalizedCount =
    Number.isFinite(unreadCount) && unreadCount > 0
      ? Math.floor(unreadCount)
      : 0;

  window.dispatchEvent(
    new CustomEvent<NotificationsUpdatedEventDetail>(
      NOTIFICATIONS_UPDATED_EVENT,
      {
        detail: { unreadCount: normalizedCount },
      },
    ),
  );
}

async function parseNotificationResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<NotificationApiResult<T>> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw error;
    }
    payload = null;
  }

  if (response.ok) {
    const parsedData = responseSchema.safeParse(payload);
    if (parsedData.success) {
      return {
        ok: true,
        data: parsedData.data,
      };
    }

    return {
      ok: false,
      kind: "api",
      status: response.status,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected response.",
      fieldErrors: {},
    };
  }

  const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
  if (parsedError.success) {
    return {
      ok: false,
      kind: "api",
      status: response.status,
      code: parsedError.data.error.code,
      message: parsedError.data.error.message,
      details: parsedError.data.error.details,
      fieldErrors: extractFieldErrors(
        parsedError.data.error.details,
        parsedError.data.error.message,
      ),
    };
  }

  return {
    ok: false,
    kind: "api",
    status: response.status,
    code: "HTTP_ERROR",
    message: `Request failed with HTTP ${response.status}.`,
    fieldErrors: {},
  };
}

async function requestNotificationJson<T>(
  path: string,
  method: "GET" | "POST",
  responseSchema: z.ZodType<T>,
  options: NotificationRequestOptions = {},
): Promise<NotificationApiResult<T>> {
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = normalizeApiBaseUrl(options.baseUrl ?? DEFAULT_API_BASE_URL);
  const endpoint = `${baseUrl}${path}`;

  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    // Propagate intentional aborts so superseded polling requests never flash an offline error.
    if (isAbortError(error, options.signal)) {
      throw error;
    }

    return {
      ok: false,
      kind: "network",
      message: NETWORK_ERROR_MESSAGE,
    };
  }

  return parseNotificationResponse(response, responseSchema, options.signal);
}

export function fetchNotifications(
  options: FetchNotificationsOptions = {},
): Promise<NotificationApiResult<NotificationsListResponse>> {
  const searchParams = new URLSearchParams();
  if (options.unreadOnly !== undefined) {
    searchParams.set("unread_only", options.unreadOnly ? "true" : "false");
  }
  if (options.limit !== undefined) {
    searchParams.set("limit", String(options.limit));
  }

  const query = searchParams.toString();
  const path = query.length > 0
    ? `/api/v1/notifications?${query}`
    : "/api/v1/notifications";

  return requestNotificationJson(
    path,
    "GET",
    notificationsListResponseSchema,
    options,
  );
}

export function fetchUnreadNotificationCount(
  options?: NotificationRequestOptions,
): Promise<NotificationApiResult<UnreadNotificationCountResponse>> {
  return requestNotificationJson(
    "/api/v1/notifications/unread-count",
    "GET",
    unreadNotificationCountResponseSchema,
    options,
  );
}

export function markNotificationRead(
  notificationId: string,
  options?: NotificationRequestOptions,
): Promise<NotificationApiResult<MarkNotificationReadResponse>> {
  return requestNotificationJson(
    `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
    "POST",
    markNotificationReadResponseSchema,
    options,
  );
}

export function markAllNotificationsRead(
  options?: NotificationRequestOptions,
): Promise<NotificationApiResult<MarkAllNotificationsReadResponse>> {
  return requestNotificationJson(
    "/api/v1/notifications/read-all",
    "POST",
    markAllNotificationsReadResponseSchema,
    options,
  );
}
