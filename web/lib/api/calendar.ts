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
  BlockDatesInput,
  BlockDatesResponse,
  BlockedDateRecord,
  CalendarDay,
  CalendarDayStatus,
  HostCalendarMonthResponse,
  UnblockDatesResponse,
} from "@/types/api";

export const CALENDAR_DAY_STATUSES = [
  "available",
  "blocked",
  "confirmed",
] as const;

export const CALENDAR_DAY_STATUS_LABELS: Readonly<
  Record<CalendarDayStatus, string>
> = {
  available: "Available",
  blocked: "Blocked",
  confirmed: "Confirmed",
};

export const CALENDAR_WEEKDAY_LABELS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export const MAX_CALENDAR_RANGE_DAYS = 366;
export const MAX_BLOCK_REASON_LENGTH = 200;

const MS_PER_UTC_DAY = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CALENDAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const UTC_MONTH_HEADING_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

// Mirror backend NUL-byte guard so client validation matches PostgreSQL-safe server schemas.
const noNullByte = (value: string): boolean => !value.includes("\0");

function parseCalendarMonthParts(month: string): {
  year: number;
  monthNumber: number;
  yearStr: string;
  monthStr: string;
} {
  const match = CALENDAR_MONTH_RE.exec(month);
  if (!match) {
    throw new RangeError(`Invalid calendar month (expected YYYY-MM): ${month}`);
  }

  const yearStr = match[1] ?? "";
  const monthStr = match[2] ?? "";
  const year = Number.parseInt(yearStr, 10);
  const monthNumber = Number.parseInt(monthStr, 10);

  // Date.UTC maps years 0..99 to 1900..1999 and PostgreSQL DATE rejects year 0000.
  if (year < 100) {
    throw new RangeError(`Calendar year must be 0100 or later: ${month}`);
  }

  return { year, monthNumber, yearStr, monthStr };
}

function parseUtcIsoDate(value: string): Date {
  const match = ISO_DATE_RE.exec(value);
  if (!match) {
    throw new RangeError(
      `Invalid ISO date format (expected YYYY-MM-DD): ${value}`,
    );
  }

  const year = Number.parseInt(match[1] ?? "", 10);
  const month = Number.parseInt(match[2] ?? "", 10);
  const day = Number.parseInt(match[3] ?? "", 10);

  if (year < 100) {
    throw new RangeError(`Calendar year must be 0100 or later: ${value}`);
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  // Reject rolled-over dates such as Feb 29 on a non-leap year.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid calendar date: ${value}`);
  }

  return date;
}

export function isValidIsoDate(value: string): boolean {
  try {
    parseUtcIsoDate(value);
    return true;
  } catch {
    return false;
  }
}

export function isValidCalendarMonth(value: string): boolean {
  try {
    parseCalendarMonthParts(value);
    return true;
  } catch {
    return false;
  }
}

export function getCurrentUtcMonth(now: Date = new Date()): string {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError("Invalid Date instance.");
  }

  const year = String(now.getUTCFullYear()).padStart(4, "0");
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function shiftCalendarMonth(month: string, deltaMonths: number): string {
  if (!Number.isSafeInteger(deltaMonths)) {
    throw new RangeError("Month offset must be a safe integer.");
  }

  const { year, monthNumber } = parseCalendarMonthParts(month);
  const totalMonths = year * 12 + (monthNumber - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = totalMonths - nextYear * 12 + 1;

  if (nextYear < 100 || nextYear > 9999) {
    throw new RangeError(
      `Shifted calendar year is out of supported range (0100-9999): ${nextYear}`,
    );
  }

  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

export function formatCalendarMonthHeading(month: string): string {
  const { year, monthNumber } = parseCalendarMonthParts(month);
  return UTC_MONTH_HEADING_FORMATTER.format(
    new Date(Date.UTC(year, monthNumber - 1, 1)),
  );
}

export function buildCalendarMonthGrid(
  month: string,
  days: readonly CalendarDay[],
): (CalendarDay | null)[] {
  const { year, monthNumber, yearStr, monthStr } =
    parseCalendarMonthParts(month);
  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

  const daysByDate = new Map<string, CalendarDay>();
  for (const day of days) {
    daysByDate.set(day.date, day);
  }

  const grid: (CalendarDay | null)[] = [];
  for (let leading = 0; leading < firstWeekday; leading += 1) {
    grid.push(null);
  }

  for (let dayOfMonth = 1; dayOfMonth <= daysInMonth; dayOfMonth += 1) {
    const isoDate = `${yearStr}-${monthStr}-${String(dayOfMonth).padStart(2, "0")}`;
    grid.push(daysByDate.get(isoDate) ?? null);
  }

  const remainder = grid.length % 7;
  if (remainder !== 0) {
    const trailingCount = 7 - remainder;
    for (let trailing = 0; trailing < trailingCount; trailing += 1) {
      grid.push(null);
    }
  }

  return grid;
}

export function extractConflictingDates(
  details?: Record<string, unknown>,
): string[] {
  if (!details) {
    return [];
  }

  const raw = details.conflicting_dates;
  if (!Array.isArray(raw)) {
    return [];
  }

  const validDates = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === "string" && isValidIsoDate(entry)) {
      validDates.add(entry);
    }
  }

  return [...validDates].sort();
}

export const calendarDayStatusSchema: z.ZodType<CalendarDayStatus> = z.enum(
  CALENDAR_DAY_STATUSES,
);

const calendarMonthStringSchema = z
  .string({ required_error: "Month is required." })
  .regex(CALENDAR_MONTH_RE, "Month must use YYYY-MM format.")
  .refine(
    isValidCalendarMonth,
    "Month must be a valid calendar month (year 0100 or later).",
  );

const isoDateStringSchema = z
  .string({ required_error: "Date is required." })
  .refine(
    isValidIsoDate,
    "Date must be a valid calendar date in YYYY-MM-DD format.",
  );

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
  // Zod v3 still invokes superRefine when a field .refine() fails, so guard before parsing.
  if (!isValidIsoDate(data.start_date) || !isValidIsoDate(data.end_date)) {
    return;
  }

  const start = parseUtcIsoDate(data.start_date);
  const end = parseUtcIsoDate(data.end_date);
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

export const calendarDaySchema: z.ZodType<CalendarDay> = z
  .object({
    date: isoDateStringSchema,
    status: calendarDayStatusSchema,
    reason: z.string().max(MAX_BLOCK_REASON_LENGTH).nullable(),
  })
  .strict();

export const blockedDateRecordSchema: z.ZodType<BlockedDateRecord> = z
  .object({
    id: z.string().uuid(),
    listing_id: z.string().uuid(),
    blocked_date: isoDateStringSchema,
    reason: z.string().max(MAX_BLOCK_REASON_LENGTH).nullable(),
    created_at: z.string().datetime(),
  })
  .strict();

export const hostCalendarMonthResponseSchema: z.ZodType<HostCalendarMonthResponse> =
  z
    .object({
      listing_id: z.string().uuid(),
      month: calendarMonthStringSchema,
      days: z.array(calendarDaySchema).min(28).max(31),
    })
    .strict();

export const blockDatesResponseSchema: z.ZodType<BlockDatesResponse> = z
  .object({
    listing_id: z.string().uuid(),
    blocked_dates: z.array(blockedDateRecordSchema),
  })
  .strict();

export const unblockDatesResponseSchema: z.ZodType<UnblockDatesResponse> = z
  .object({
    listing_id: z.string().uuid(),
    unblocked_dates: z.array(isoDateStringSchema),
  })
  .strict();

export const blockDatesInputSchema = z
  .object({
    start_date: isoDateStringSchema,
    end_date: isoDateStringSchema,
    reason: optionalNullableReasonSchema,
  })
  .superRefine(refineInclusiveDateRange);

export const unblockDatesRangeSchema = z
  .object({
    start_date: isoDateStringSchema,
    end_date: isoDateStringSchema,
  })
  .superRefine(refineInclusiveDateRange);

export type CalendarApiResult<T> = AuthApiResult<T>;
export type CalendarRequestOptions = AuthRequestOptions;

async function parseCalendarResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
): Promise<CalendarApiResult<T>> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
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

async function requestCalendarJson<T>(
  path: string,
  method: "GET" | "POST" | "DELETE",
  responseSchema: z.ZodType<T>,
  body: unknown,
  options: CalendarRequestOptions = {},
): Promise<CalendarApiResult<T>> {
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = normalizeApiBaseUrl(options.baseUrl ?? DEFAULT_API_BASE_URL);
  const endpoint = `${baseUrl}${path}`;

  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    // Propagate intentional aborts so superseded requests never flash an offline error.
    if (isAbortError(error, options.signal)) {
      throw error;
    }

    return {
      ok: false,
      kind: "network",
      message: NETWORK_ERROR_MESSAGE,
    };
  }

  return parseCalendarResponse(response, responseSchema);
}

export function fetchHostListingCalendar(
  listingId: string,
  month?: string,
  options?: CalendarRequestOptions,
): Promise<CalendarApiResult<HostCalendarMonthResponse>> {
  const trimmedMonth = month?.trim();
  const query =
    trimmedMonth && trimmedMonth.length > 0
      ? `?${new URLSearchParams({ month: trimmedMonth }).toString()}`
      : "";

  return requestCalendarJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}/calendar${query}`,
    "GET",
    hostCalendarMonthResponseSchema,
    undefined,
    options,
  );
}

export function blockHostListingDates(
  listingId: string,
  input: BlockDatesInput,
  options?: CalendarRequestOptions,
): Promise<CalendarApiResult<BlockDatesResponse>> {
  return requestCalendarJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}/calendar/blocked-dates`,
    "POST",
    blockDatesResponseSchema,
    input,
    options,
  );
}

export function unblockHostListingDates(
  listingId: string,
  range: { start_date: string; end_date: string },
  options?: CalendarRequestOptions,
): Promise<CalendarApiResult<UnblockDatesResponse>> {
  const query = new URLSearchParams({
    start_date: range.start_date,
    end_date: range.end_date,
  }).toString();

  return requestCalendarJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}/calendar/blocked-dates?${query}`,
    "DELETE",
    unblockDatesResponseSchema,
    undefined,
    options,
  );
}
