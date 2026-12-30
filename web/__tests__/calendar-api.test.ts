import { describe, expect, it } from "vitest";
import {
  CALENDAR_DAY_STATUSES,
  CALENDAR_DAY_STATUS_LABELS,
  CALENDAR_WEEKDAY_LABELS,
  MAX_BLOCK_REASON_LENGTH,
  MAX_CALENDAR_RANGE_DAYS,
  blockDatesInputSchema,
  blockHostListingDates,
  buildCalendarMonthGrid,
  extractConflictingDates,
  fetchHostListingCalendar,
  formatCalendarMonthHeading,
  getCurrentUtcMonth,
  shiftCalendarMonth,
  unblockDatesRangeSchema,
  unblockHostListingDates,
} from "@/lib/api/calendar";
import type {
  BlockDatesResponse,
  CalendarDay,
  HostCalendarMonthResponse,
  UnblockDatesResponse,
} from "@/types/api";

const LISTING_ID = "33333333-3333-4333-8333-333333333333";
const BLOCK_1_ID = "66666666-6666-4666-8666-666666666666";
const BLOCK_2_ID = "77777777-7777-4777-8777-777777777777";

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function createMockFetch(
  responseFactory: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Response | Promise<Response>,
) {
  const calls: CapturedRequest[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return responseFactory(input, init);
  };
  return { calls, mockFetch };
}

function buildMonthDays(
  month: string,
  daysInMonth: number,
  overrides: Record<string, Partial<CalendarDay>> = {},
): CalendarDay[] {
  const days: CalendarDay[] = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    const override = overrides[date];
    days.push({
      date,
      status: override?.status ?? "available",
      reason: override?.reason ?? null,
    });
  }
  return days;
}

describe("calendar constants and UTC helpers", () => {
  it("exports expected constants and English labels", () => {
    expect(CALENDAR_DAY_STATUSES).toEqual([
      "available",
      "blocked",
      "confirmed",
    ]);
    expect(CALENDAR_DAY_STATUS_LABELS).toEqual({
      available: "Available",
      blocked: "Blocked",
      confirmed: "Confirmed",
    });
    expect(CALENDAR_WEEKDAY_LABELS).toEqual([
      "Sun",
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
    ]);
    expect(MAX_CALENDAR_RANGE_DAYS).toBe(366);
    expect(MAX_BLOCK_REASON_LENGTH).toBe(200);
  });

  it("formats current UTC month without local timezone drift", () => {
    expect(getCurrentUtcMonth(new Date("2027-05-01T00:00:00.000Z"))).toBe(
      "2027-05",
    );
    expect(getCurrentUtcMonth(new Date("2027-04-30T23:59:59.999Z"))).toBe(
      "2027-04",
    );
    expect(() => getCurrentUtcMonth(new Date(Number.NaN))).toThrow(RangeError);
  });

  it("shifts months cleanly across year boundaries", () => {
    expect(shiftCalendarMonth("2027-12", 1)).toBe("2028-01");
    expect(shiftCalendarMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftCalendarMonth("2027-05", 14)).toBe("2028-07");
    expect(shiftCalendarMonth("2027-05", -17)).toBe("2025-12");
    expect(() => shiftCalendarMonth("2027-13", 1)).toThrow(RangeError);
    expect(() => shiftCalendarMonth("0099-01", 1)).toThrow(RangeError);
  });

  it("formats UTC calendar month headings in English", () => {
    expect(formatCalendarMonthHeading("2027-05")).toBe("May 2027");
    expect(formatCalendarMonthHeading("2028-02")).toBe("February 2028");
    expect(formatCalendarMonthHeading("2026-12")).toBe("December 2026");
    expect(() => formatCalendarMonthHeading("2027-00")).toThrow(RangeError);
  });

  it("builds Sunday-first 7-column month grids including leap-year and non-leap-year February", () => {
    // 2028-02-01 is Tuesday (weekday 2), leap year with 29 days -> 2 leading + 29 + 4 trailing = 35 cells.
    const feb2028Days = buildMonthDays("2028-02", 29, {
      "2028-02-29": { status: "blocked", reason: "Leap day maintenance" },
    });
    const feb2028Grid = buildCalendarMonthGrid("2028-02", feb2028Days);
    expect(feb2028Grid.length % 7).toBe(0);
    expect(feb2028Grid).toHaveLength(35);
    expect(feb2028Grid[0]).toBeNull();
    expect(feb2028Grid[1]).toBeNull();
    expect(feb2028Grid[2]?.date).toBe("2028-02-01");
    expect(feb2028Grid[30]).toEqual({
      date: "2028-02-29",
      status: "blocked",
      reason: "Leap day maintenance",
    });
    expect(feb2028Grid[31]).toBeNull();
    expect(feb2028Grid[34]).toBeNull();

    // 2027-02-01 is Monday (weekday 1), non-leap year with 28 days -> 1 leading + 28 + 6 trailing = 35 cells.
    const feb2027Days = buildMonthDays("2027-02", 28);
    const feb2027Grid = buildCalendarMonthGrid("2027-02", feb2027Days);
    expect(feb2027Grid).toHaveLength(35);
    expect(feb2027Grid[0]).toBeNull();
    expect(feb2027Grid[1]?.date).toBe("2027-02-01");
    expect(feb2027Grid[28]?.date).toBe("2027-02-28");
    expect(feb2027Grid[29]).toBeNull();

    // 2026-02-01 is Sunday (weekday 0), 28 days -> exact 28 cells with no padding.
    const feb2026Days = buildMonthDays("2026-02", 28);
    const feb2026Grid = buildCalendarMonthGrid("2026-02", feb2026Days);
    expect(feb2026Grid).toHaveLength(28);
    expect(feb2026Grid[0]?.date).toBe("2026-02-01");
    expect(feb2026Grid[27]?.date).toBe("2026-02-28");
  });

  it("extracts valid sorted unique conflicting_dates from error details", () => {
    expect(
      extractConflictingDates({
        conflicting_dates: [
          "2027-05-22",
          "2027-05-20",
          "2027-05-20",
          "2027-02-29",
          123,
        ],
      }),
    ).toEqual(["2027-05-20", "2027-05-22"]);

    expect(extractConflictingDates(undefined)).toEqual([]);
    expect(extractConflictingDates({ conflicting_dates: "2027-05-20" })).toEqual(
      [],
    );
  });
});

describe("calendar input schemas", () => {
  it("validates inclusive date ranges, normalizes blank reasons, and rejects invalid inputs", () => {
    const singleDay = blockDatesInputSchema.safeParse({
      start_date: "2027-05-20",
      end_date: "2027-05-20",
      reason: "  Owner maintenance  ",
    });
    expect(singleDay.success).toBe(true);
    if (singleDay.success) {
      expect(singleDay.data.reason).toBe("Owner maintenance");
    }

    const blankReason = blockDatesInputSchema.safeParse({
      start_date: "2027-05-20",
      end_date: "2027-05-22",
      reason: "   ",
    });
    expect(blankReason.success).toBe(true);
    if (blankReason.success) {
      expect(blankReason.data.reason).toBeNull();
    }

    expect(
      blockDatesInputSchema.safeParse({
        start_date: "2027-05-22",
        end_date: "2027-05-20",
      }).success,
    ).toBe(false);

    expect(
      blockDatesInputSchema.safeParse({
        start_date: "2027-02-29",
        end_date: "2027-03-01",
      }).success,
    ).toBe(false);

    expect(
      blockDatesInputSchema.safeParse({
        start_date: "2027-01-01",
        end_date: "2028-01-02",
      }).success,
    ).toBe(false);

    expect(
      blockDatesInputSchema.safeParse({
        start_date: "2027-05-20",
        end_date: "2027-05-20",
        reason: "a".repeat(MAX_BLOCK_REASON_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      blockDatesInputSchema.safeParse({
        start_date: "2027-05-20",
        end_date: "2027-05-20",
        reason: "bad\0reason",
      }).success,
    ).toBe(false);

    expect(
      unblockDatesRangeSchema.safeParse({
        start_date: "2027-05-20",
        end_date: "2027-05-21",
      }).success,
    ).toBe(true);
  });
});

describe("calendar API client", () => {
  it("fetches monthly calendar (GET) with optional month query and credentials", async () => {
    const payload: HostCalendarMonthResponse = {
      listing_id: LISTING_ID,
      month: "2027-05",
      days: buildMonthDays("2027-05", 31, {
        "2027-05-20": { status: "blocked", reason: "Owner maintenance" },
        "2027-05-25": { status: "confirmed", reason: null },
      }),
    };

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await fetchHostListingCalendar(LISTING_ID, "2027-05", {
      baseUrl: "http://localhost:23313/",
      headers: { Cookie: "mini_airbnb_session=tok" },
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({ ok: true, data: payload });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/calendar?month=2027-05`,
    );
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(new Headers(calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=tok",
    );

    const defaultMonthResult = await fetchHostListingCalendar(
      LISTING_ID,
      undefined,
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: mockFetch,
      },
    );
    expect(defaultMonthResult.ok).toBe(true);
    expect(calls[1]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/calendar`,
    );
  });

  it("blocks dates via POST and parses BlockDatesResponse", async () => {
    const payload: BlockDatesResponse = {
      listing_id: LISTING_ID,
      blocked_dates: [
        {
          id: BLOCK_1_ID,
          listing_id: LISTING_ID,
          blocked_date: "2027-05-20",
          reason: "Owner maintenance",
          created_at: "2026-12-30T10:00:00.000Z",
        },
        {
          id: BLOCK_2_ID,
          listing_id: LISTING_ID,
          blocked_date: "2027-05-21",
          reason: "Owner maintenance",
          created_at: "2026-12-30T10:00:00.000Z",
        },
      ],
    };

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await blockHostListingDates(
      LISTING_ID,
      {
        start_date: "2027-05-20",
        end_date: "2027-05-21",
        reason: "Owner maintenance",
      },
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: mockFetch,
      },
    );

    expect(result).toEqual({ ok: true, data: payload });
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/calendar/blocked-dates`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({
        start_date: "2027-05-20",
        end_date: "2027-05-21",
        reason: "Owner maintenance",
      }),
    );
  });

  it("unblocks dates via DELETE with start_date and end_date query parameters", async () => {
    const payload: UnblockDatesResponse = {
      listing_id: LISTING_ID,
      unblocked_dates: ["2027-05-20", "2027-05-21"],
    };

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await unblockHostListingDates(
      LISTING_ID,
      {
        start_date: "2027-05-20",
        end_date: "2027-05-21",
      },
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: mockFetch,
      },
    );

    expect(result).toEqual({ ok: true, data: payload });
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/calendar/blocked-dates?start_date=2027-05-20&end_date=2027-05-21`,
    );
    expect(calls[0]?.init?.method).toBe("DELETE");
    expect(calls[0]?.init?.body).toBeUndefined();
    expect(calls[0]?.init?.credentials).toBe("include");
  });

  it("maps 409 CALENDAR_DATE_CONFIRMED with conflicting_dates details", async () => {
    const { mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "CALENDAR_DATE_CONFIRMED",
              message:
                "Cannot block dates that already have a confirmed booking.",
              details: {
                conflicting_dates: ["2027-05-20", "2027-05-21"],
              },
            },
          }),
          {
            status: 409,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const result = await blockHostListingDates(
      LISTING_ID,
      {
        start_date: "2027-05-19",
        end_date: "2027-05-22",
      },
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: mockFetch,
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok && result.kind === "api") {
      expect(result.status).toBe(409);
      expect(result.code).toBe("CALENDAR_DATE_CONFIRMED");
      expect(extractConflictingDates(result.details)).toEqual([
        "2027-05-20",
        "2027-05-21",
      ]);
    }
  });

  it("maps 403 FORBIDDEN, network failures, and rethrows AbortError", async () => {
    const { mockFetch: forbiddenFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "FORBIDDEN",
              message: "You do not have permission to manage this listing.",
            },
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const forbiddenResult = await fetchHostListingCalendar(
      LISTING_ID,
      "2027-05",
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: forbiddenFetch,
      },
    );
    expect(forbiddenResult).toEqual({
      ok: false,
      kind: "api",
      status: 403,
      code: "FORBIDDEN",
      message: "You do not have permission to manage this listing.",
      details: undefined,
      fieldErrors: {},
    });

    const networkResult = await unblockHostListingDates(
      LISTING_ID,
      { start_date: "2027-05-20", end_date: "2027-05-20" },
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: async () => {
          throw new TypeError("Failed to fetch");
        },
      },
    );
    expect(networkResult.ok).toBe(false);
    if (!networkResult.ok) {
      expect(networkResult.kind).toBe("network");
    }

    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchHostListingCalendar(LISTING_ID, "2027-05", {
        baseUrl: "http://localhost:23313",
        signal: controller.signal,
        fetchImpl: async () => {
          throw new DOMException("Aborted", "AbortError");
        },
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
