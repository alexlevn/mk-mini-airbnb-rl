import { Hono, type Context } from "hono";
import {
  blockDatesRequestSchema,
  calendarMonthQuerySchema,
  getCurrentUtcMonth,
  listingIdParamSchema,
  unblockDatesQuerySchema,
  type CalendarDayStatus,
  type CalendarMonthDay,
} from "@mini-airbnb/core";
import {
  blockHostListingDates,
  findListingHostId,
  getHostListingCalendarMonth,
  unblockHostListingDates,
  type BlockedDateRow,
  type ConfirmedDatesProvider,
  type DbInstance,
} from "@mini-airbnb/db";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import { assertResourceOwner } from "../middleware/ownership-guard.js";

export interface CalendarDayDto {
  readonly date: string;
  readonly status: CalendarDayStatus;
  readonly reason: string | null;
}

export interface BlockedDateDto {
  readonly id: string;
  readonly listing_id: string;
  readonly blocked_date: string;
  readonly reason: string | null;
  readonly created_at: string;
}

export interface HostCalendarMonthResponseDto {
  readonly listing_id: string;
  readonly month: string;
  readonly days: CalendarDayDto[];
}

export interface BlockDatesResponseDto {
  readonly listing_id: string;
  readonly blocked_dates: BlockedDateDto[];
}

export interface UnblockDatesResponseDto {
  readonly listing_id: string;
  readonly unblocked_dates: string[];
}

export interface HostCalendarRouteDeps {
  readonly db: DbInstance;
  readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  readonly now?: () => Date;
}

export function toCalendarDayDto(day: CalendarMonthDay): CalendarDayDto {
  return {
    date: day.date,
    status: day.status,
    reason: day.reason,
  };
}

export function toBlockedDateDto(row: BlockedDateRow): BlockedDateDto {
  return {
    id: row.id,
    listing_id: row.listingId,
    blocked_date: row.blockedDate,
    reason: row.reason,
    created_at: row.createdAt.toISOString(),
  };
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

function parseListingIdParam(
  c: Context<AppEnv>,
): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly response: Response } {
  const parsed = listingIdParamSchema.safeParse(c.req.param("listingId"));
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(c, 400, "VALIDATION_ERROR", "Invalid listing identifier.", {
        issues: parsed.error.issues.map((issue) => ({
          path: "listingId",
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, id: parsed.data };
}

async function authorizeHostListing(
  c: Context<AppEnv>,
  db: DbInstance,
): Promise<
  | { readonly ok: true; readonly listingId: string }
  | { readonly ok: false; readonly response: Response }
> {
  const authUser = c.get("authUser");
  if (!authUser) {
    return {
      ok: false,
      response: jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {}),
    };
  }

  const listingId = parseListingIdParam(c);
  if (!listingId.ok) {
    return listingId;
  }

  const hostId = await findListingHostId(db, listingId.id);
  if (hostId === null) {
    return {
      ok: false,
      response: jsonError(c, 404, "NOT_FOUND", "Listing not found.", {}),
    };
  }

  // Check ownership before validating query/body so unauthorized callers always receive 403.
  assertResourceOwner(authUser, hostId);
  return { ok: true, listingId: listingId.id };
}

export function hostCalendarRoutes(deps: HostCalendarRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.get("/:listingId/calendar", requireUser, async (c) => {
    const auth = await authorizeHostListing(c, deps.db);
    if (!auth.ok) {
      return auth.response;
    }

    const parsed = calendarMonthQuerySchema.safeParse({
      month: c.req.query("month"),
    });
    if (!parsed.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid calendar month query parameter.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const month = parsed.data.month ?? getCurrentUtcMonth(getNow());
    const result = await getHostListingCalendarMonth(
      deps.db,
      auth.listingId,
      month,
      deps.confirmedDatesProvider,
    );

    if (result.kind === "not_found") {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    const response: HostCalendarMonthResponseDto = {
      listing_id: result.listing.id,
      month: result.month,
      days: result.days.map(toCalendarDayDto),
    };
    return c.json(response, 200);
  });

  router.post("/:listingId/calendar/blocked-dates", requireUser, async (c) => {
    const auth = await authorizeHostListing(c, deps.db);
    if (!auth.ok) {
      return auth.response;
    }

    const parsed = await parseBody(c.req.raw, blockDatesRequestSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const result = await blockHostListingDates(
      deps.db,
      {
        listingId: auth.listingId,
        startDate: parsed.data.start_date,
        endDate: parsed.data.end_date,
        reason: parsed.data.reason ?? null,
      },
      deps.confirmedDatesProvider,
    );

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "confirmed_conflict":
        return jsonError(
          c,
          409,
          "CALENDAR_DATE_CONFIRMED",
          "Cannot block dates that already have a confirmed booking.",
          {
            conflicting_dates: result.conflictingDates,
          },
        );
      case "blocked": {
        const response: BlockDatesResponseDto = {
          listing_id: result.listing.id,
          blocked_dates: result.blockedDates.map(toBlockedDateDto),
        };
        return c.json(response, 200);
      }
    }
  });

  router.delete("/:listingId/calendar/blocked-dates", requireUser, async (c) => {
    const auth = await authorizeHostListing(c, deps.db);
    if (!auth.ok) {
      return auth.response;
    }

    const parsed = unblockDatesQuerySchema.safeParse({
      start_date: c.req.query("start_date"),
      end_date: c.req.query("end_date"),
    });
    if (!parsed.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid date range query parameters.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const result = await unblockHostListingDates(
      deps.db,
      {
        listingId: auth.listingId,
        startDate: parsed.data.start_date,
        endDate: parsed.data.end_date,
      },
      deps.confirmedDatesProvider,
    );

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "confirmed_conflict":
        return jsonError(
          c,
          409,
          "CALENDAR_DATE_CONFIRMED",
          "Cannot unblock dates that have a confirmed booking.",
          {
            conflicting_dates: result.conflictingDates,
          },
        );
      case "unblocked": {
        const response: UnblockDatesResponseDto = {
          listing_id: result.listing.id,
          unblocked_dates: result.unblockedDates,
        };
        return c.json(response, 200);
      }
    }
  });

  return router;
}
