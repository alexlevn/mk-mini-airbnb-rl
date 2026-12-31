import { Hono, type Context } from "hono";
import {
  runMaintenanceBodySchema,
  type BookingCompletedEmailParams,
  type MaintenanceRunResult,
  type NotificationEvent,
  type NotificationService,
} from "@mini-airbnb/core";
import {
  completePastConfirmedBookings,
  expireOverduePendingBookings,
  extractPgErrorCode,
  type DbInstance,
  type MaintenanceSweepOptions,
} from "@mini-airbnb/db";
import { parseOptionalBody, type ParseBodyResult } from "../lib/parse-body.js";
import type { AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";

export type NodeEnvMode = "development" | "test" | "production";
export type SendBookingCompletedEmailFn = (params: BookingCompletedEmailParams) => Promise<void>;

const PG_FOREIGN_KEY_VIOLATION = "23503";

export interface RunMaintenanceResponseDto {
  readonly expired_count: number;
  readonly completed_count: number;
  readonly ran_at: string;
}

export interface MaintenanceExecutionDeps {
  readonly db: DbInstance;
  readonly notificationService: NotificationService;
  readonly now?: () => Date;
}

export interface InternalRouteDeps extends MaintenanceExecutionDeps {
  readonly nodeEnv: NodeEnvMode;
}

function mapParseBodyError<T>(
  c: Context<AppEnv>,
  result: Extract<ParseBodyResult<T>, { readonly ok: false }>,
): Response {
  if (result.reason === "too_large") {
    return jsonError(c, 413, "PAYLOAD_TOO_LARGE", result.message, {});
  }
  return jsonError(c, 400, "VALIDATION_ERROR", result.message, result.details ?? {});
}

// Shared by both the HTTP internal trigger and the periodic background loop so maintenance logic never drifts.
export async function runMaintenanceOnce(
  deps: MaintenanceExecutionDeps,
  overrideNow?: Date,
  options?: MaintenanceSweepOptions,
): Promise<MaintenanceRunResult> {
  const effectiveNow = overrideNow ?? (deps.now ? deps.now() : new Date());
  const expired = await expireOverduePendingBookings(deps.db, effectiveNow, options);
  const completed = await completePastConfirmedBookings(deps.db, effectiveNow, options);

  const events: NotificationEvent[] = [
    ...expired.notifications.map(
      (notification): NotificationEvent => ({
        type: "booking_expired",
        recipientUserId: notification.guestId,
        recipientEmail: notification.guestEmail,
        guestName: notification.guestName,
        listingTitle: notification.listingTitle,
        bookingId: notification.bookingId,
        checkIn: notification.checkIn,
        checkOut: notification.checkOut,
        nights: notification.nights,
        expiresAt: notification.expiresAt,
        createdAt: effectiveNow,
      }),
    ),
    ...completed.notifications.map(
      (notification): NotificationEvent => ({
        type: "booking_completed",
        recipientUserId: notification.guestId,
        recipientEmail: notification.guestEmail,
        guestName: notification.guestName,
        listingTitle: notification.listingTitle,
        bookingId: notification.bookingId,
        checkIn: notification.checkIn,
        checkOut: notification.checkOut,
        nights: notification.nights,
        createdAt: effectiveNow,
      }),
    ),
  ];

  if (events.length > 0) {
    let firstError: unknown = null;
    let hasError = false;

    for (const event of events) {
      try {
        await deps.notificationService.dispatch(event);
      } catch (err) {
        // Ignore stale recipients deleted concurrently between the booking sweep and notification insert.
        if (extractPgErrorCode(err) === PG_FOREIGN_KEY_VIOLATION) {
          continue;
        }
        if (!hasError) {
          firstError = err;
          hasError = true;
        }
      }
    }

    if (hasError) {
      throw firstError;
    }
  }

  return {
    expiredCount: expired.expiredCount,
    completedCount: completed.completedCount,
    ranAt: effectiveNow,
  };
}

export function internalRoutes(deps: InternalRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.post("/run-maintenance", async (c) => {
    // Hide the local/test maintenance endpoint completely in production.
    if (deps.nodeEnv === "production") {
      return jsonError(c, 404, "NOT_FOUND", "Route not found.", {});
    }

    const parsedBody = await parseOptionalBody(c.req.raw, runMaintenanceBodySchema);
    if (!parsedBody.ok) {
      return mapParseBodyError(c, parsedBody);
    }

    if (
      (parsedBody.data.now !== undefined || parsedBody.data.listing_id !== undefined) &&
      deps.nodeEnv !== "test"
    ) {
      return jsonError(
        c,
        400,
        "VALIDATION_ERROR",
        "Test overrides are only allowed in test mode.",
        {},
      );
    }

    const overrideNow =
      parsedBody.data.now !== undefined ? new Date(parsedBody.data.now) : undefined;
    const sweepOptions =
      parsedBody.data.listing_id !== undefined
        ? { listingId: parsedBody.data.listing_id }
        : undefined;
    const result = await runMaintenanceOnce(deps, overrideNow, sweepOptions);

    const response: RunMaintenanceResponseDto = {
      expired_count: result.expiredCount,
      completed_count: result.completedCount,
      ran_at: result.ranAt.toISOString(),
    };
    return c.json(response, 200);
  });

  return router;
}
