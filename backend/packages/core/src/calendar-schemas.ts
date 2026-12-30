import { z } from "zod";
import { parseIsoDate } from "./format.js";

export const CALENDAR_DAY_STATUSES = ["available", "blocked", "confirmed"] as const;
export type CalendarDayStatus = (typeof CALENDAR_DAY_STATUSES)[number];

export const MAX_CALENDAR_RANGE_DAYS = 366;
export const MAX_BLOCK_REASON_LENGTH = 200;

export interface CalendarMonthBounds {
  readonly startDate: string;
  readonly endDate: string;
  readonly daysInMonth: number;
}

export interface CalendarMonthDay {
  readonly date: string;
  readonly status: CalendarDayStatus;
  readonly reason: string | null;
}

const MS_PER_UTC_DAY = 86_400_000;
const CALENDAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

export function isValidIsoDate(value: string): boolean {
  try {
    parseIsoDate(value);
    return true;
  } catch {
    return false;
  }
}

export function formatUtcDate(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError("Invalid Date instance.");
  }

  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getCurrentUtcMonth(now: Date = new Date()): string {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError("Invalid Date instance.");
  }

  const year = String(now.getUTCFullYear()).padStart(4, "0");
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getMonthDateBounds(month: string): CalendarMonthBounds {
  const match = CALENDAR_MONTH_RE.exec(month);
  if (!match) {
    throw new RangeError(`Invalid calendar month (expected YYYY-MM): ${month}`);
  }

  const yearStr = match[1] ?? "";
  const monthStr = match[2] ?? "";
  const year = Number.parseInt(yearStr, 10);
  const monthNumber = Number.parseInt(monthStr, 10);

  // Date.UTC treats years 0..99 as 1900..1999 and PostgreSQL DATE rejects year 0000.
  if (year < 100) {
    throw new RangeError(`Calendar year must be 0100 or later: ${month}`);
  }

  // Day 0 of the following UTC month resolves the exact last day (including leap-year Feb 29).
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

  return {
    startDate: `${yearStr}-${monthStr}-01`,
    endDate: `${yearStr}-${monthStr}-${String(daysInMonth).padStart(2, "0")}`,
    daysInMonth,
  };
}

// Host block/unblock ranges are inclusive on both ends [startDate, endDate], unlike half-open bookings.
export function expandInclusiveDateRange(startDate: string, endDate: string): string[] {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  const diffMs = end.getTime() - start.getTime();

  if (diffMs < 0) {
    throw new RangeError("end_date must be on or after start_date.");
  }

  const spanDays = Math.trunc(diffMs / MS_PER_UTC_DAY) + 1;
  if (spanDays > MAX_CALENDAR_RANGE_DAYS) {
    throw new RangeError(`Date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days.`);
  }

  const dates: string[] = [];
  for (let offset = 0; offset < spanDays; offset += 1) {
    dates.push(formatUtcDate(new Date(start.getTime() + offset * MS_PER_UTC_DAY)));
  }

  return dates;
}

export function buildCalendarMonthDays(
  month: string,
  blockedByDate: ReadonlyMap<string, string | null>,
  confirmedDates: ReadonlySet<string>,
): CalendarMonthDay[] {
  const { startDate, endDate } = getMonthDateBounds(month);
  const dates = expandInclusiveDateRange(startDate, endDate);

  return dates.map((date) => {
    // Confirmed bookings take precedence over manual host blocks in the calendar view.
    if (confirmedDates.has(date)) {
      return {
        date,
        status: "confirmed",
        reason: null,
      };
    }

    if (blockedByDate.has(date)) {
      return {
        date,
        status: "blocked",
        reason: blockedByDate.get(date) ?? null,
      };
    }

    return {
      date,
      status: "available",
      reason: null,
    };
  });
}

export const calendarMonthStringSchema = z
  .string({ required_error: "Month is required." })
  .regex(CALENDAR_MONTH_RE, "Month must use YYYY-MM format.")
  .refine(
    (value) => isValidIsoDate(`${value}-01`),
    "Month must be a valid calendar month (year 0100 or later).",
  );

export const isoDateStringSchema = z
  .string({ required_error: "Date is required." })
  .refine(isValidIsoDate, "Date must be a valid calendar date in YYYY-MM-DD format.");

const optionalNullableReasonSchema = z
  .string({ invalid_type_error: "Reason must be a string." })
  .trim()
  .max(
    MAX_BLOCK_REASON_LENGTH,
    `Reason must be at most ${MAX_BLOCK_REASON_LENGTH} characters.`,
  )
  .refine(noNullByte, "Reason contains invalid characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

function refineInclusiveDateRange(
  data: { start_date: string; end_date: string },
  ctx: z.RefinementCtx,
): void {
  // Zod runs object-level superRefine even when a field .refine() failed (DIRTY state).
  if (!isValidIsoDate(data.start_date) || !isValidIsoDate(data.end_date)) {
    return;
  }

  const start = parseIsoDate(data.start_date);
  const end = parseIsoDate(data.end_date);
  const diffMs = end.getTime() - start.getTime();

  if (diffMs < 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["end_date"],
      message: "End date must be on or after start date.",
    });
    return;
  }

  const spanDays = Math.trunc(diffMs / MS_PER_UTC_DAY) + 1;
  if (spanDays > MAX_CALENDAR_RANGE_DAYS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["end_date"],
      message: `Date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days.`,
    });
  }
}

export const calendarMonthQuerySchema = z.object({
  month: calendarMonthStringSchema.optional(),
});

export const blockDatesRequestSchema = z
  .object({
    start_date: isoDateStringSchema,
    end_date: isoDateStringSchema,
    reason: optionalNullableReasonSchema,
  })
  .superRefine(refineInclusiveDateRange);

export const unblockDatesQuerySchema = z
  .object({
    start_date: isoDateStringSchema,
    end_date: isoDateStringSchema,
  })
  .superRefine(refineInclusiveDateRange);

export type CalendarMonthQueryInput = z.infer<typeof calendarMonthQuerySchema>;
export type BlockDatesRequestInput = z.infer<typeof blockDatesRequestSchema>;
export type UnblockDatesQueryInput = z.infer<typeof unblockDatesQuerySchema>;
