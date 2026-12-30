import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  CALENDAR_DAY_STATUSES,
  MAX_BLOCK_REASON_LENGTH,
  MAX_CALENDAR_RANGE_DAYS,
  blockDatesRequestSchema,
  buildCalendarMonthDays,
  calendarMonthQuerySchema,
  calendarMonthStringSchema,
  expandInclusiveDateRange,
  formatUtcDate,
  getCurrentUtcMonth,
  getMonthDateBounds,
  isValidIsoDate,
  isoDateStringSchema,
  unblockDatesQuerySchema,
} from "./index.js";

describe("calendar-schemas constants and UTC date helpers", () => {
  it("exports expected status enum and limits", () => {
    expect(CALENDAR_DAY_STATUSES).toEqual(["available", "blocked", "confirmed"]);
    expect(MAX_CALENDAR_RANGE_DAYS).toBe(366);
    expect(MAX_BLOCK_REASON_LENGTH).toBe(200);
  });

  it("validates ISO calendar dates strictly", () => {
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("2027-02-28")).toBe(true);
    expect(isValidIsoDate("2027-02-29")).toBe(false);
    expect(isValidIsoDate("2027-04-31")).toBe(false);
    expect(isValidIsoDate("2027-13-01")).toBe(false);
    expect(isValidIsoDate("2027-5-1")).toBe(false);
    expect(isValidIsoDate("2027-05-10T00:00:00Z")).toBe(false);
  });

  it("formats UTC dates and current UTC month independent of local timezone", () => {
    expect(formatUtcDate(new Date("2027-01-01T00:30:00.000Z"))).toBe("2027-01-01");
    expect(formatUtcDate(new Date("2027-12-31T23:59:59.999Z"))).toBe("2027-12-31");
    expect(getCurrentUtcMonth(new Date("2027-01-01T00:00:00.000Z"))).toBe("2027-01");
    expect(getCurrentUtcMonth(new Date("2027-12-31T23:59:59.999Z"))).toBe("2027-12");
    expect(() => formatUtcDate(new Date(Number.NaN))).toThrow(RangeError);
    expect(() => getCurrentUtcMonth(new Date(Number.NaN))).toThrow(RangeError);
  });

  it("computes exact month date bounds including leap and non-leap Februaries", () => {
    expect(getMonthDateBounds("2028-02")).toEqual({
      startDate: "2028-02-01",
      endDate: "2028-02-29",
      daysInMonth: 29,
    });
    expect(getMonthDateBounds("2027-02")).toEqual({
      startDate: "2027-02-01",
      endDate: "2027-02-28",
      daysInMonth: 28,
    });
    expect(getMonthDateBounds("2027-04")).toEqual({
      startDate: "2027-04-01",
      endDate: "2027-04-30",
      daysInMonth: 30,
    });
    expect(getMonthDateBounds("2027-05")).toEqual({
      startDate: "2027-05-01",
      endDate: "2027-05-31",
      daysInMonth: 31,
    });
    expect(() => getMonthDateBounds("2027-00")).toThrow(RangeError);
    expect(() => getMonthDateBounds("2027-13")).toThrow(RangeError);
    expect(() => getMonthDateBounds("2027-5")).toThrow(RangeError);
    expect(() => getMonthDateBounds("0000-01")).toThrow(RangeError);
    expect(() => getMonthDateBounds("0028-02")).toThrow(RangeError);
  });

  it("expands inclusive date ranges across single day, month boundary, and year boundary", () => {
    expect(expandInclusiveDateRange("2027-05-10", "2027-05-10")).toEqual([
      "2027-05-10",
    ]);
    expect(expandInclusiveDateRange("2027-05-10", "2027-05-12")).toEqual([
      "2027-05-10",
      "2027-05-11",
      "2027-05-12",
    ]);
    expect(expandInclusiveDateRange("2028-02-28", "2028-03-02")).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
      "2028-03-02",
    ]);
    expect(expandInclusiveDateRange("2027-12-30", "2028-01-02")).toEqual([
      "2027-12-30",
      "2027-12-31",
      "2028-01-01",
      "2028-01-02",
    ]);

    // Exactly 366 days (a full leap year) is permitted.
    const fullLeapYear = expandInclusiveDateRange("2028-01-01", "2028-12-31");
    expect(fullLeapYear).toHaveLength(366);
    expect(fullLeapYear[0]).toBe("2028-01-01");
    expect(fullLeapYear[365]).toBe("2028-12-31");

    // 367 days exceeds MAX_CALENDAR_RANGE_DAYS.
    expect(() => expandInclusiveDateRange("2028-01-01", "2029-01-01")).toThrow(
      RangeError,
    );
    // Reversed range throws RangeError.
    expect(() => expandInclusiveDateRange("2027-05-12", "2027-05-10")).toThrow(
      RangeError,
    );
  });

  it("builds month days with confirmed > blocked > available precedence and preserves reasons", () => {
    const blockedByDate = new Map<string, string | null>([
      ["2027-02-05", "Deep cleaning"],
      ["2027-02-06", null],
      ["2027-02-10", "Should be overridden by confirmed"],
    ]);
    const confirmedDates = new Set<string>(["2027-02-10", "2027-02-11"]);

    const days = buildCalendarMonthDays("2027-02", blockedByDate, confirmedDates);
    expect(days).toHaveLength(28);
    expect(days[0]).toEqual({
      date: "2027-02-01",
      status: "available",
      reason: null,
    });
    expect(days[4]).toEqual({
      date: "2027-02-05",
      status: "blocked",
      reason: "Deep cleaning",
    });
    expect(days[5]).toEqual({
      date: "2027-02-06",
      status: "blocked",
      reason: null,
    });
    expect(days[9]).toEqual({
      date: "2027-02-10",
      status: "confirmed",
      reason: null,
    });
    expect(days[10]).toEqual({
      date: "2027-02-11",
      status: "confirmed",
      reason: null,
    });
    expect(days[27]).toEqual({
      date: "2027-02-28",
      status: "available",
      reason: null,
    });
  });
});

describe("calendar Zod schemas", () => {
  it("validates calendarMonthStringSchema and calendarMonthQuerySchema", () => {
    expect(calendarMonthStringSchema.parse("2027-05")).toBe("2027-05");
    expect(calendarMonthQuerySchema.parse({})).toEqual({});
    expect(calendarMonthQuerySchema.parse({ month: "2028-02" })).toEqual({
      month: "2028-02",
    });

    for (const invalid of [
      "",
      "2027-00",
      "2027-13",
      "2027-5",
      "2027-05-01",
      "abcd-ef",
      "0000-01",
      "0028-02",
    ]) {
      expect(calendarMonthQuerySchema.safeParse({ month: invalid }).success).toBe(false);
    }
  });

  it("validates isoDateStringSchema strictly", () => {
    expect(isoDateStringSchema.parse("2028-02-29")).toBe("2028-02-29");
    expect(isoDateStringSchema.safeParse("2027-02-29").success).toBe(false);
    expect(isoDateStringSchema.safeParse("2027-05-00").success).toBe(false);
  });

  it("validates blockDatesRequestSchema for single day, multi-day, reason trimming/null, and rejections", () => {
    expect(
      blockDatesRequestSchema.parse({
        start_date: "2027-05-10",
        end_date: "2027-05-10",
      }),
    ).toEqual({
      start_date: "2027-05-10",
      end_date: "2027-05-10",
    });

    expect(
      blockDatesRequestSchema.parse({
        start_date: "2027-05-10",
        end_date: "2027-05-12",
        reason: "  Family visit  ",
      }),
    ).toEqual({
      start_date: "2027-05-10",
      end_date: "2027-05-12",
      reason: "Family visit",
    });

    expect(
      blockDatesRequestSchema.parse({
        start_date: "2027-05-10",
        end_date: "2027-05-12",
        reason: "   ",
      }),
    ).toEqual({
      start_date: "2027-05-10",
      end_date: "2027-05-12",
      reason: null,
    });

    expect(
      blockDatesRequestSchema.parse({
        start_date: "2027-05-10",
        end_date: "2027-05-12",
        reason: null,
      }),
    ).toEqual({
      start_date: "2027-05-10",
      end_date: "2027-05-12",
      reason: null,
    });

    // Exact 200-char reason and 366-day range are accepted.
    const maxReason = "a".repeat(MAX_BLOCK_REASON_LENGTH);
    expect(
      blockDatesRequestSchema.parse({
        start_date: "2028-01-01",
        end_date: "2028-12-31",
        reason: maxReason,
      }).reason,
    ).toBe(maxReason);

    // Reject reason > 200 chars.
    expect(
      blockDatesRequestSchema.safeParse({
        start_date: "2027-05-10",
        end_date: "2027-05-10",
        reason: "a".repeat(MAX_BLOCK_REASON_LENGTH + 1),
      }).success,
    ).toBe(false);

    // Reject NUL byte in reason.
    expect(
      blockDatesRequestSchema.safeParse({
        start_date: "2027-05-10",
        end_date: "2027-05-10",
        reason: "Bad\0reason",
      }).success,
    ).toBe(false);

    // Reject invalid calendar date (non-leap Feb 29).
    expect(
      blockDatesRequestSchema.safeParse({
        start_date: "2027-02-29",
        end_date: "2027-03-01",
      }).success,
    ).toBe(false);

    // Reject reversed range.
    const reversed = blockDatesRequestSchema.safeParse({
      start_date: "2027-05-12",
      end_date: "2027-05-10",
    });
    expect(reversed.success).toBe(false);
    if (!reversed.success) {
      expect(reversed.error.issues[0]?.path).toEqual(["end_date"]);
    }

    // Reject > 366 days.
    const tooLong = blockDatesRequestSchema.safeParse({
      start_date: "2028-01-01",
      end_date: "2029-01-01",
    });
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) {
      expect(tooLong.error.issues[0]?.path).toEqual(["end_date"]);
    }
  });

  it("validates unblockDatesQuerySchema for inclusive ranges and rejections", () => {
    expect(
      unblockDatesQuerySchema.parse({
        start_date: "2027-05-10",
        end_date: "2027-05-10",
      }),
    ).toEqual({
      start_date: "2027-05-10",
      end_date: "2027-05-10",
    });

    expect(
      unblockDatesQuerySchema.parse({
        start_date: "2028-01-01",
        end_date: "2028-12-31",
      }),
    ).toEqual({
      start_date: "2028-01-01",
      end_date: "2028-12-31",
    });

    expect(
      unblockDatesQuerySchema.safeParse({
        start_date: "2027-05-12",
        end_date: "2027-05-10",
      }).success,
    ).toBe(false);

    expect(
      unblockDatesQuerySchema.safeParse({
        start_date: "2028-01-01",
        end_date: "2029-01-01",
      }).success,
    ).toBe(false);

    expect(
      unblockDatesQuerySchema.safeParse({
        start_date: "2027-02-29",
        end_date: "2027-03-01",
      }).success,
    ).toBe(false);

    expect(
      unblockDatesQuerySchema.safeParse({
        start_date: "2027-05-10",
      }).success,
    ).toBe(false);
  });
});

describe("contracts/openapi.yaml host calendar paths and schemas", () => {
  it("defines all 2 calendar path keys (3 operations) and 7 DTO schemas", () => {
    const contractPath = path.resolve(
      import.meta.dirname,
      "../../../../contracts/openapi.yaml",
    );
    const spec = YAML.parse(fs.readFileSync(contractPath, "utf8")) as {
      paths: Record<string, Record<string, unknown>>;
      components: {
        schemas: Record<
          string,
          {
            enum?: string[];
            additionalProperties?: boolean;
            required?: string[];
            properties?: Record<string, unknown>;
          }
        >;
      };
    };

    const expectedOperations: Record<string, string[]> = {
      "/api/v1/host/listings/{listingId}/calendar": ["get"],
      "/api/v1/host/listings/{listingId}/calendar/blocked-dates": ["post", "delete"],
    };

    let operationCount = 0;
    for (const [routePath, methods] of Object.entries(expectedOperations)) {
      const pathItem = spec.paths[routePath];
      expect(pathItem, `Missing OpenAPI path ${routePath}`).toBeDefined();
      for (const method of methods) {
        expect(
          pathItem?.[method],
          `Missing ${method.toUpperCase()} ${routePath}`,
        ).toBeDefined();
        operationCount += 1;
      }
    }
    expect(operationCount).toBe(3);

    const expectedSchemas = [
      "CalendarDayStatus",
      "CalendarDay",
      "BlockedDateRecord",
      "HostCalendarMonthResponse",
      "BlockDatesRequest",
      "BlockDatesResponse",
      "UnblockDatesResponse",
    ] as const;

    for (const schemaName of expectedSchemas) {
      expect(
        spec.components.schemas[schemaName],
        `Missing OpenAPI schema ${schemaName}`,
      ).toBeDefined();
    }

    expect(spec.components.schemas.CalendarDayStatus?.enum).toEqual([
      "available",
      "blocked",
      "confirmed",
    ]);
    for (const objectSchemaName of expectedSchemas.slice(1)) {
      expect(spec.components.schemas[objectSchemaName]?.additionalProperties).toBe(false);
    }
    expect(spec.components.schemas.CalendarDay?.required).toEqual([
      "date",
      "status",
      "reason",
    ]);
    expect(spec.components.schemas.BlockedDateRecord?.required).toEqual([
      "id",
      "listing_id",
      "blocked_date",
      "reason",
      "created_at",
    ]);
    expect(spec.components.schemas.HostCalendarMonthResponse?.required).toEqual([
      "listing_id",
      "month",
      "days",
    ]);
    expect(spec.components.schemas.BlockDatesRequest?.required).toEqual([
      "start_date",
      "end_date",
    ]);
    expect(spec.components.schemas.BlockDatesResponse?.required).toEqual([
      "listing_id",
      "blocked_dates",
    ]);
    expect(spec.components.schemas.UnblockDatesResponse?.required).toEqual([
      "listing_id",
      "unblocked_dates",
    ]);
  });
});
