import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { asc, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  CALENDAR_DAY_STATUSES,
  MAX_BLOCK_REASON_LENGTH,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import {
  blockedDates,
  createDbPool,
  pingDatabase,
  users,
  type ConfirmedDatesProvider,
} from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type { AuthUser } from "../src/middleware/auth-guard.js";
import type {
  BlockDatesResponseDto,
  HostCalendarMonthResponseDto,
  UnblockDatesResponseDto,
} from "../src/routes/calendar.js";

interface OpenApiSchemaObject {
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
  readonly enum?: readonly string[];
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: {
      readonly CalendarDayStatus: OpenApiSchemaObject;
      readonly CalendarDay: OpenApiSchemaObject;
      readonly BlockedDateRecord: OpenApiSchemaObject;
      readonly HostCalendarMonthResponse: OpenApiSchemaObject;
      readonly BlockDatesRequest: OpenApiSchemaObject;
      readonly BlockDatesResponse: OpenApiSchemaObject;
      readonly UnblockDatesResponse: OpenApiSchemaObject;
      readonly ErrorResponse: OpenApiSchemaObject;
      readonly ErrorDetail: OpenApiSchemaObject;
    };
  };
}

interface ErrorResponseBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details: Record<string, unknown>;
  };
}

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 4 });
const createdEmails: string[] = [];

function uniqueEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@example.com`;
  createdEmails.push(email.toLowerCase());
  return email;
}

function loadOpenApiContract(): OpenApiDoc {
  const contractPath = path.resolve(import.meta.dirname, "../../../../contracts/openapi.yaml");
  const raw = fs.readFileSync(contractPath, "utf8");
  return YAML.parse(raw) as OpenApiDoc;
}

function buildTestApp(
  options: {
    readonly now?: () => Date;
    readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  } = {},
) {
  return createApp({
    db,
    pingDb: () => pingDatabase(db),
    mailerConfig: { host: config.smtpHost, port: config.smtpPort },
    corsOrigins: config.corsOrigins,
    webBaseUrl: config.webBaseUrl,
    cookieSecure: false,
    confirmedDatesProvider: options.confirmedDatesProvider,
    now: options.now,
  });
}

function extractCookiePair(setCookieHeader: string | null): string {
  expect(setCookieHeader).not.toBeNull();
  const firstSegment = (setCookieHeader ?? "").split(";")[0]?.trim() ?? "";
  expect(firstSegment.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
  return firstSegment;
}

async function registerTestUser(
  app: ReturnType<typeof createApp>,
  prefix: string,
  fullName: string,
): Promise<{ readonly user: AuthUser; readonly token: string; readonly cookie: string }> {
  const response = await app.request("/api/v1/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(prefix),
      password: "Password123!",
      full_name: fullName,
    }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { user: AuthUser; token: string };
  const cookie = extractCookiePair(response.headers.get("set-cookie"));
  return { user: body.user, token: body.token, cookie };
}

async function createHostListing(
  app: ReturnType<typeof createApp>,
  token: string,
  title = "Calendar Test Loft",
): Promise<string> {
  const response = await app.request("/api/v1/host/listings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      title,
      description: "Quiet stay used for host calendar integration tests.",
      property_type: "apartment",
      city: "Hanoi",
      neighborhood: "Tay Ho",
      full_address: "18 Xuan Dieu Street",
      max_guests: 2,
      bedrooms: 1,
      beds: 1,
      bathrooms: 1,
      nightly_price_cents: 9500,
    }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { listing: { id: string } };
  return body.listing.id;
}

async function sendJson(
  app: ReturnType<typeof createApp>,
  method: "POST" | "PATCH",
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function listBlockedDateRows(listingId: string) {
  return db
    .select()
    .from(blockedDates)
    .where(eq(blockedDates.listingId, listingId))
    .orderBy(asc(blockedDates.blockedDate));
}

afterAll(async () => {
  try {
    if (createdEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdEmails));
    }
  } finally {
    await pool.end();
  }
});

describe("Host calendar read, block, unblock & validation (AC-P0-3.1)", () => {
  it("reads default UTC month and explicit leap/non-leap months via both Cookie and Bearer auth", async () => {
    const fixedClock = () => new Date("2027-05-10T12:00:00.000Z");
    const app = buildTestApp({ now: fixedClock });
    const host = await registerTestUser(app, "cal-read-host", "Calendar Host");
    const listingId = await createHostListing(app, host.token);

    const defaultRes = await app.request(`/api/v1/host/listings/${listingId}/calendar`, {
      headers: { Cookie: host.cookie },
    });
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.headers.get("cache-control")).toBe("no-store");
    const defaultBody = (await defaultRes.json()) as HostCalendarMonthResponseDto;
    expect(defaultBody.listing_id).toBe(listingId);
    expect(defaultBody.month).toBe("2027-05");
    expect(defaultBody.days).toHaveLength(31);
    expect(defaultBody.days[0]).toEqual({ date: "2027-05-01", status: "available", reason: null });
    expect(defaultBody.days[30]).toEqual({ date: "2027-05-31", status: "available", reason: null });
    expect(defaultBody.days.every((day) => day.status === "available" && day.reason === null)).toBe(
      true,
    );

    const leapRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=2028-02`,
      {
        headers: { Authorization: `Bearer ${host.token}` },
      },
    );
    expect(leapRes.status).toBe(200);
    expect(leapRes.headers.get("cache-control")).toBe("no-store");
    const leapBody = (await leapRes.json()) as HostCalendarMonthResponseDto;
    expect(leapBody.month).toBe("2028-02");
    expect(leapBody.days).toHaveLength(29);
    expect(leapBody.days[28]?.date).toBe("2028-02-29");

    const nonLeapRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=2027-02`,
      {
        headers: { Cookie: host.cookie },
      },
    );
    expect(nonLeapRes.status).toBe(200);
    const nonLeapBody = (await nonLeapRes.json()) as HostCalendarMonthResponseDto;
    expect(nonLeapBody.month).toBe("2027-02");
    expect(nonLeapBody.days).toHaveLength(28);
    expect(nonLeapBody.days[27]?.date).toBe("2027-02-28");
  });

  it("blocks single days and ranges idempotently, updates reason, and unblocks idempotently", async () => {
    const app = buildTestApp({ now: () => new Date("2027-05-10T12:00:00.000Z") });
    const host = await registerTestUser(app, "cal-crud-host", "CRUD Host");
    const listingId = await createHostListing(app, host.token);
    const bearerHeaders = { Authorization: `Bearer ${host.token}` };
    const cookieHeaders = { Cookie: host.cookie };

    const singleBlockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        start_date: "2027-05-15",
        end_date: "2027-05-15",
      },
      cookieHeaders,
    );
    expect(singleBlockRes.status).toBe(200);
    expect(singleBlockRes.headers.get("cache-control")).toBe("no-store");
    const singleBlockBody = (await singleBlockRes.json()) as BlockDatesResponseDto;
    expect(singleBlockBody.listing_id).toBe(listingId);
    expect(singleBlockBody.blocked_dates).toHaveLength(1);
    expect(singleBlockBody.blocked_dates[0]?.blocked_date).toBe("2027-05-15");
    expect(singleBlockBody.blocked_dates[0]?.reason).toBeNull();

    const rangeBlockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        start_date: "2027-05-20",
        end_date: "2027-05-21",
        reason: "  Owner maintenance  ",
      },
      bearerHeaders,
    );
    expect(rangeBlockRes.status).toBe(200);
    const rangeBlockBody = (await rangeBlockRes.json()) as BlockDatesResponseDto;
    expect(rangeBlockBody.blocked_dates.map((row) => row.blocked_date)).toEqual([
      "2027-05-20",
      "2027-05-21",
    ]);
    expect(rangeBlockBody.blocked_dates.every((row) => row.reason === "Owner maintenance")).toBe(
      true,
    );
    const originalCreatedAt20 = rangeBlockBody.blocked_dates[0]?.created_at;

    const dbRowsAfterFirstBlock = await listBlockedDateRows(listingId);
    expect(dbRowsAfterFirstBlock.map((row) => [row.blockedDate, row.reason])).toEqual([
      ["2027-05-15", null],
      ["2027-05-20", "Owner maintenance"],
      ["2027-05-21", "Owner maintenance"],
    ]);

    const monthAfterBlockRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=2027-05`,
      { headers: bearerHeaders },
    );
    expect(monthAfterBlockRes.status).toBe(200);
    const monthAfterBlock = (await monthAfterBlockRes.json()) as HostCalendarMonthResponseDto;
    const byDate = new Map(monthAfterBlock.days.map((day) => [day.date, day]));
    expect(byDate.get("2027-05-15")).toEqual({
      date: "2027-05-15",
      status: "blocked",
      reason: null,
    });
    expect(byDate.get("2027-05-20")).toEqual({
      date: "2027-05-20",
      status: "blocked",
      reason: "Owner maintenance",
    });
    expect(byDate.get("2027-05-21")).toEqual({
      date: "2027-05-21",
      status: "blocked",
      reason: "Owner maintenance",
    });
    expect(byDate.get("2027-05-19")).toEqual({
      date: "2027-05-19",
      status: "available",
      reason: null,
    });
    expect(byDate.get("2027-05-22")).toEqual({
      date: "2027-05-22",
      status: "available",
      reason: null,
    });

    // Re-block overlapping range 20..22 to verify idempotency and reason update without duplicates.
    const reblockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        start_date: "2027-05-20",
        end_date: "2027-05-22",
        reason: "Updated reason",
      },
      bearerHeaders,
    );
    expect(reblockRes.status).toBe(200);
    const reblockBody = (await reblockRes.json()) as BlockDatesResponseDto;
    expect(reblockBody.blocked_dates.map((row) => [row.blocked_date, row.reason])).toEqual([
      ["2027-05-20", "Updated reason"],
      ["2027-05-21", "Updated reason"],
      ["2027-05-22", "Updated reason"],
    ]);
    expect(reblockBody.blocked_dates[0]?.created_at).toBe(originalCreatedAt20);

    const dbRowsAfterReblock = await listBlockedDateRows(listingId);
    expect(dbRowsAfterReblock).toHaveLength(4);
    expect(
      dbRowsAfterReblock
        .filter((row) => row.blockedDate >= "2027-05-20" && row.blockedDate <= "2027-05-22")
        .map((row) => [row.blockedDate, row.reason]),
    ).toEqual([
      ["2027-05-20", "Updated reason"],
      ["2027-05-21", "Updated reason"],
      ["2027-05-22", "Updated reason"],
    ]);

    // Unblock 20..21 and confirm 22 and 15 stay blocked.
    const unblockRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates?start_date=2027-05-20&end_date=2027-05-21`,
      {
        method: "DELETE",
        headers: cookieHeaders,
      },
    );
    expect(unblockRes.status).toBe(200);
    expect(unblockRes.headers.get("cache-control")).toBe("no-store");
    const unblockBody = (await unblockRes.json()) as UnblockDatesResponseDto;
    expect(unblockBody).toEqual({
      listing_id: listingId,
      unblocked_dates: ["2027-05-20", "2027-05-21"],
    });

    const dbRowsAfterUnblock = await listBlockedDateRows(listingId);
    expect(dbRowsAfterUnblock.map((row) => row.blockedDate)).toEqual(["2027-05-15", "2027-05-22"]);

    const monthAfterUnblockRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=2027-05`,
      { headers: bearerHeaders },
    );
    const monthAfterUnblock = (await monthAfterUnblockRes.json()) as HostCalendarMonthResponseDto;
    const afterUnblockByDate = new Map(monthAfterUnblock.days.map((day) => [day.date, day]));
    expect(afterUnblockByDate.get("2027-05-20")).toEqual({
      date: "2027-05-20",
      status: "available",
      reason: null,
    });
    expect(afterUnblockByDate.get("2027-05-21")).toEqual({
      date: "2027-05-21",
      status: "available",
      reason: null,
    });
    expect(afterUnblockByDate.get("2027-05-22")).toEqual({
      date: "2027-05-22",
      status: "blocked",
      reason: "Updated reason",
    });

    // Unblocking already-available dates succeeds idempotently with empty array.
    const secondUnblockRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates?start_date=2027-05-20&end_date=2027-05-21`,
      {
        method: "DELETE",
        headers: bearerHeaders,
      },
    );
    expect(secondUnblockRes.status).toBe(200);
    const secondUnblockBody = (await secondUnblockRes.json()) as UnblockDatesResponseDto;
    expect(secondUnblockBody).toEqual({
      listing_id: listingId,
      unblocked_dates: [],
    });
  });

  it("returns 400 VALIDATION_ERROR for invalid listing UUID, month, date ranges, and reasons", async () => {
    const app = buildTestApp();
    const host = await registerTestUser(app, "cal-val-host", "Validation Host");
    const listingId = await createHostListing(app, host.token);
    const authHeaders = { Authorization: `Bearer ${host.token}` };

    const invalidUuidRes = await app.request("/api/v1/host/listings/not-a-uuid/calendar", {
      headers: authHeaders,
    });
    expect(invalidUuidRes.status).toBe(400);
    expect(invalidUuidRes.headers.get("cache-control")).toBe("no-store");
    const invalidUuidBody = (await invalidUuidRes.json()) as ErrorResponseBody;
    expect(invalidUuidBody.error.code).toBe("VALIDATION_ERROR");

    const invalidMonthRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=2027-13`,
      { headers: authHeaders },
    );
    expect(invalidMonthRes.status).toBe(400);
    expect(invalidMonthRes.headers.get("cache-control")).toBe("no-store");
    expect(((await invalidMonthRes.json()) as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );

    const invalidBodies: unknown[] = [
      "{not-json",
      { start_date: "2027-05-20", end_date: "2027-05-19" },
      { start_date: "2027-02-29", end_date: "2027-02-29" },
      { start_date: "2027-01-01", end_date: "2028-01-02" },
      {
        start_date: "2027-05-10",
        end_date: "2027-05-10",
        reason: "a".repeat(MAX_BLOCK_REASON_LENGTH + 1),
      },
      {
        start_date: "2027-05-10",
        end_date: "2027-05-10",
        reason: "bad\u0000reason",
      },
    ];

    for (const payload of invalidBodies) {
      const res = await sendJson(
        app,
        "POST",
        `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
        payload,
        authHeaders,
      );
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as ErrorResponseBody;
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }

    const invalidDeleteQueries = [
      "",
      "?start_date=2027-05-10",
      "?end_date=2027-05-10",
      "?start_date=2027-05-20&end_date=2027-05-19",
      "?start_date=2027-02-29&end_date=2027-02-29",
      "?start_date=2027-01-01&end_date=2028-01-02",
    ];

    for (const query of invalidDeleteQueries) {
      const res = await app.request(
        `/api/v1/host/listings/${listingId}/calendar/blocked-dates${query}`,
        {
          method: "DELETE",
          headers: authHeaders,
        },
      );
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as ErrorResponseBody;
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }

    expect(await listBlockedDateRows(listingId)).toHaveLength(0);
  });
});

describe("Confirmed booking date protection (AC-P0-3.2)", () => {
  it("shows confirmed dates and atomically rejects overlapping block or unblock with 409 CALENDAR_DATE_CONFIRMED", async () => {
    const confirmedSet = new Set(["2027-05-24", "2027-05-25"]);
    const confirmedDatesProvider: ConfirmedDatesProvider = (_tx, query) => {
      const matched = [...confirmedSet].filter(
        (date) => date >= query.startDate && date <= query.endDate,
      );
      return Promise.resolve(new Set(matched));
    };

    const app = buildTestApp({
      now: () => new Date("2027-05-10T12:00:00.000Z"),
      confirmedDatesProvider,
    });
    const host = await registerTestUser(app, "cal-confirmed-host", "Confirmed Host");
    const listingId = await createHostListing(app, host.token);
    const authHeaders = { Authorization: `Bearer ${host.token}` };

    const monthRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=2027-05`,
      { headers: authHeaders },
    );
    expect(monthRes.status).toBe(200);
    const monthBody = (await monthRes.json()) as HostCalendarMonthResponseDto;
    const byDate = new Map(monthBody.days.map((day) => [day.date, day]));
    expect(byDate.get("2027-05-24")).toEqual({
      date: "2027-05-24",
      status: "confirmed",
      reason: null,
    });
    expect(byDate.get("2027-05-25")).toEqual({
      date: "2027-05-25",
      status: "confirmed",
      reason: null,
    });
    expect(byDate.get("2027-05-23")).toEqual({
      date: "2027-05-23",
      status: "available",
      reason: null,
    });

    // Blocking a range overlapping confirmed dates fails atomically: zero rows inserted (not even May 23).
    const conflictBlockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        start_date: "2027-05-23",
        end_date: "2027-05-25",
        reason: "Should fail atomically",
      },
      authHeaders,
    );
    expect(conflictBlockRes.status).toBe(409);
    expect(conflictBlockRes.headers.get("cache-control")).toBe("no-store");
    const conflictBlockBody = (await conflictBlockRes.json()) as ErrorResponseBody;
    expect(conflictBlockBody.error.code).toBe("CALENDAR_DATE_CONFIRMED");
    expect(conflictBlockBody.error.details.conflicting_dates).toEqual([
      "2027-05-24",
      "2027-05-25",
    ]);
    expect(await listBlockedDateRows(listingId)).toHaveLength(0);

    // Block May 23 cleanly first, then attempt to unblock 23..25: must 409 and preserve May 23.
    const block23Res = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        start_date: "2027-05-23",
        end_date: "2027-05-23",
        reason: "Prep day",
      },
      authHeaders,
    );
    expect(block23Res.status).toBe(200);

    const conflictUnblockRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates?start_date=2027-05-23&end_date=2027-05-25`,
      {
        method: "DELETE",
        headers: authHeaders,
      },
    );
    expect(conflictUnblockRes.status).toBe(409);
    expect(conflictUnblockRes.headers.get("cache-control")).toBe("no-store");
    const conflictUnblockBody = (await conflictUnblockRes.json()) as ErrorResponseBody;
    expect(conflictUnblockBody.error.code).toBe("CALENDAR_DATE_CONFIRMED");
    expect(conflictUnblockBody.error.details.conflicting_dates).toEqual([
      "2027-05-24",
      "2027-05-25",
    ]);

    const rowsAfterConflictUnblock = await listBlockedDateRows(listingId);
    expect(rowsAfterConflictUnblock.map((row) => [row.blockedDate, row.reason])).toEqual([
      ["2027-05-23", "Prep day"],
    ]);
  });
});

describe("Ownership enforcement, auth, 404 & cache headers (AC-P0-3.3)", () => {
  it("enforces 403 FORBIDDEN for another host before query/body validation, plus 401 and 404 with no-store", async () => {
    const app = buildTestApp();
    const hostA = await registerTestUser(app, "cal-owner-a", "Host A");
    const hostB = await registerTestUser(app, "cal-other-b", "Host B");

    // Switch Host B into active_mode = "host" to prove host mode never bypasses resource ownership.
    const switchModeRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile/mode",
      { active_mode: "host" },
      { Authorization: `Bearer ${hostB.token}` },
    );
    expect(switchModeRes.status).toBe(200);

    const listingId = await createHostListing(app, hostA.token, "Host A Sanctuary");
    const seedBlockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        start_date: "2027-06-05",
        end_date: "2027-06-05",
        reason: "Private stay",
      },
      { Authorization: `Bearer ${hostA.token}` },
    );
    expect(seedBlockRes.status).toBe(200);

    const hostBHeaders = { Authorization: `Bearer ${hostB.token}` };

    const getForbidden = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=not-a-month`,
      { headers: hostBHeaders },
    );
    expect(getForbidden.status).toBe(403);
    expect(getForbidden.headers.get("cache-control")).toBe("no-store");
    expect(((await getForbidden.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");

    const postForbidden = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      { start_date: "invalid", end_date: "2020-01-01" },
      hostBHeaders,
    );
    expect(postForbidden.status).toBe(403);
    expect(postForbidden.headers.get("cache-control")).toBe("no-store");
    expect(((await postForbidden.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");

    const deleteForbidden = await app.request(
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        method: "DELETE",
        headers: hostBHeaders,
      },
    );
    expect(deleteForbidden.status).toBe(403);
    expect(deleteForbidden.headers.get("cache-control")).toBe("no-store");
    expect(((await deleteForbidden.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");

    // Ensure Host A's blocked date remained untouched.
    const rowsAfterForbidden = await listBlockedDateRows(listingId);
    expect(rowsAfterForbidden.map((row) => [row.blockedDate, row.reason])).toEqual([
      ["2027-06-05", "Private stay"],
    ]);

    // Unauthenticated callers receive 401 UNAUTHORIZED with Cache-Control: no-store.
    const unauthRequests = [
      app.request(`/api/v1/host/listings/${listingId}/calendar`),
      sendJson(app, "POST", `/api/v1/host/listings/${listingId}/calendar/blocked-dates`, {
        start_date: "2027-06-06",
        end_date: "2027-06-06",
      }),
      app.request(
        `/api/v1/host/listings/${listingId}/calendar/blocked-dates?start_date=2027-06-05&end_date=2027-06-05`,
        { method: "DELETE" },
      ),
    ];

    for (const reqPromise of unauthRequests) {
      const res = await reqPromise;
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
    }

    // Missing listing UUIDs return 404 NOT_FOUND with Cache-Control: no-store.
    const missingId = randomUUID();
    const hostAHeaders = { Authorization: `Bearer ${hostA.token}` };
    const notFoundRequests = [
      app.request(`/api/v1/host/listings/${missingId}/calendar`, { headers: hostAHeaders }),
      sendJson(
        app,
        "POST",
        `/api/v1/host/listings/${missingId}/calendar/blocked-dates`,
        { start_date: "2027-06-06", end_date: "2027-06-06" },
        hostAHeaders,
      ),
      app.request(
        `/api/v1/host/listings/${missingId}/calendar/blocked-dates?start_date=2027-06-06&end_date=2027-06-06`,
        { method: "DELETE", headers: hostAHeaders },
      ),
    ];

    for (const reqPromise of notFoundRequests) {
      const res = await reqPromise;
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");
    }
  });
});

describe("OpenAPI contract parity for host calendar endpoints", () => {
  it("declares the 2 calendar path keys (3 operations) and matches runtime DTO shapes", async () => {
    const contract = loadOpenApiContract();
    const expectedOperations: readonly [string, string][] = [
      ["/api/v1/host/listings/{listingId}/calendar", "get"],
      ["/api/v1/host/listings/{listingId}/calendar/blocked-dates", "post"],
      ["/api/v1/host/listings/{listingId}/calendar/blocked-dates", "delete"],
    ];

    for (const [routePath, method] of expectedOperations) {
      const pathItem = contract.paths[routePath];
      expect(pathItem).toBeDefined();
      expect(pathItem?.[method]).toBeDefined();
    }

    expect(contract.components.schemas.CalendarDayStatus.enum).toEqual([...CALENDAR_DAY_STATUSES]);

    const monthRespKeys = [
      ...(contract.components.schemas.HostCalendarMonthResponse.required ?? []),
    ].sort();
    const dayKeys = [...(contract.components.schemas.CalendarDay.required ?? [])].sort();
    const blockRespKeys = [
      ...(contract.components.schemas.BlockDatesResponse.required ?? []),
    ].sort();
    const blockedRecordKeys = [
      ...(contract.components.schemas.BlockedDateRecord.required ?? []),
    ].sort();
    const unblockRespKeys = [
      ...(contract.components.schemas.UnblockDatesResponse.required ?? []),
    ].sort();
    const errorKeys = [...(contract.components.schemas.ErrorResponse.required ?? [])].sort();
    const allowedErrorDetailKeys = Object.keys(
      contract.components.schemas.ErrorDetail.properties ?? {},
    );

    const app = buildTestApp({ now: () => new Date("2027-07-01T00:00:00.000Z") });
    const host = await registerTestUser(app, "cal-contract-host", "Contract Calendar Host");
    const listingId = await createHostListing(app, host.token);
    const authHeaders = { Authorization: `Bearer ${host.token}` };

    const blockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        start_date: "2027-07-10",
        end_date: "2027-07-10",
        reason: "Contract check",
      },
      authHeaders,
    );
    expect(blockRes.status).toBe(200);
    const blockBody = (await blockRes.json()) as Record<string, unknown> & {
      blocked_dates: Record<string, unknown>[];
    };
    expect(Object.keys(blockBody).sort()).toEqual(blockRespKeys);
    expect(Object.keys(blockBody.blocked_dates[0] ?? {}).sort()).toEqual(blockedRecordKeys);

    const monthRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar?month=2027-07`,
      { headers: authHeaders },
    );
    expect(monthRes.status).toBe(200);
    const monthBody = (await monthRes.json()) as Record<string, unknown> & {
      days: Record<string, unknown>[];
    };
    expect(Object.keys(monthBody).sort()).toEqual(monthRespKeys);
    expect(Object.keys(monthBody.days[0] ?? {}).sort()).toEqual(dayKeys);

    const unblockRes = await app.request(
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates?start_date=2027-07-10&end_date=2027-07-10`,
      {
        method: "DELETE",
        headers: authHeaders,
      },
    );
    expect(unblockRes.status).toBe(200);
    const unblockBody = (await unblockRes.json()) as Record<string, unknown>;
    expect(Object.keys(unblockBody).sort()).toEqual(unblockRespKeys);

    const errorRes = await app.request(`/api/v1/host/listings/${randomUUID()}/calendar`, {
      headers: authHeaders,
    });
    expect(errorRes.status).toBe(404);
    const errorBody = (await errorRes.json()) as { error: Record<string, unknown> };
    expect(Object.keys(errorBody).sort()).toEqual(errorKeys);
    for (const key of Object.keys(errorBody.error)) {
      expect(allowedErrorDetailKeys).toContain(key);
    }
  });
});
