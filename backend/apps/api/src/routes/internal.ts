import { Hono, type Context } from "hono";
import {
  runMaintenanceBodySchema,
  type BookingCompletedEmailParams,
  type MaintenanceRunResult,
} from "@mini-airbnb/core";
import {
  completePastConfirmedBookings,
  expireOverduePendingBookings,
  type DbInstance,
  type MaintenanceSweepOptions,
} from "@mini-airbnb/db";
import { parseOptionalBody, type ParseBodyResult } from "../lib/parse-body.js";
import type { AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import type { SendBookingExpiredEmailFn } from "./bookings.js";

export type NodeEnvMode = "development" | "test" | "production";
export type SendBookingCompletedEmailFn = (params: BookingCompletedEmailParams) => Promise<void>;

export interface RunMaintenanceResponseDto {
  readonly expired_count: number;
  readonly completed_count: number;
  readonly ran_at: string;
}

export interface MaintenanceExecutionDeps {
  readonly db: DbInstance;
  readonly webBaseUrl: string;
  readonly sendBookingExpiredEmail: SendBookingExpiredEmailFn;
  readonly sendBookingCompletedEmail: SendBookingCompletedEmailFn;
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

  let firstNotificationError: Error | null = null;
  for (const notification of expired.notifications) {
    try {
      await deps.sendBookingExpiredEmail({
        to: notification.guestEmail,
        guestName: notification.guestName,
        listingTitle: notification.listingTitle,
        bookingId: notification.bookingId,
        checkIn: notification.checkIn,
        checkOut: notification.checkOut,
        nights: notification.nights,
        expiresAt: notification.expiresAt,
        webBaseUrl: deps.webBaseUrl,
      });
    } catch (err) {
      // Attempt remaining maintenance emails even if one fails, then surface the failure without swallowing it.
      if (firstNotificationError === null) {
        firstNotificationError =
          err instanceof Error ? err : new Error("Failed to send booking expiration email.");
      }
    }
  }

  for (const notification of completed.notifications) {
    try {
      await deps.sendBookingCompletedEmail({
        to: notification.guestEmail,
        guestName: notification.guestName,
        listingTitle: notification.listingTitle,
        bookingId: notification.bookingId,
        checkIn: notification.checkIn,
        checkOut: notification.checkOut,
        nights: notification.nights,
        webBaseUrl: deps.webBaseUrl,
      });
    } catch (err) {
      if (firstNotificationError === null) {
        firstNotificationError =
          err instanceof Error ? err : new Error("Failed to send booking completion email.");
      }
    }
  }

  if (firstNotificationError !== null) {
    throw firstNotificationError;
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
