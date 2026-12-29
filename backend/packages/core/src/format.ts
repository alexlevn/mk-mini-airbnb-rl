const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_UTC_DAY = 86_400_000;

const USD_WHOLE_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const UTC_DISPLAY_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatUsdCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError("USD cents must be a non-negative safe integer.");
  }

  // Use integer division/modulo to avoid floating-point drift on large values.
  const wholeDollars = Math.trunc(cents / 100);
  const remainderCents = cents % 100;
  const formattedDollars = USD_WHOLE_FORMATTER.format(wholeDollars);

  if (remainderCents === 0) {
    return formattedDollars;
  }

  return `${formattedDollars}.${String(remainderCents).padStart(2, "0")}`;
}

export function formatNightlyRate(cents: number): string {
  return `${formatUsdCents(cents)} / night`;
}

export function parseIsoDate(isoDate: string): Date {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) {
    throw new RangeError(`Invalid ISO date format (expected YYYY-MM-DD): ${isoDate}`);
  }

  const year = Number.parseInt(match[1] ?? "", 10);
  const month = Number.parseInt(match[2] ?? "", 10);
  const day = Number.parseInt(match[3] ?? "", 10);

  const date = new Date(Date.UTC(year, month - 1, day));
  // Verify calendar components did not roll over (e.g. Feb 29 on non-leap year).
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid calendar date: ${isoDate}`);
  }

  return date;
}

export function formatDisplayDateUtc(isoDate: string): string {
  return UTC_DISPLAY_DATE_FORMATTER.format(parseIsoDate(isoDate));
}

// Half-open [check_in, check_out) night count using UTC midnight dates.
export function diffNights(checkInIso: string, checkOutIso: string): number {
  const checkIn = parseIsoDate(checkInIso);
  const checkOut = parseIsoDate(checkOutIso);
  const diffMs = checkOut.getTime() - checkIn.getTime();

  if (diffMs <= 0) {
    throw new RangeError("check_out must be strictly after check_in.");
  }

  return Math.trunc(diffMs / MS_PER_UTC_DAY);
}

const SAFE_UPLOAD_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

// Media URLs are stored relative (/uploads/...) so Web, iOS, and Android resolve their own host.
export function resolveRelativeUploadPath(inputPath: string): string {
  const trimmed = inputPath.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes("\0") ||
    trimmed.includes("\\") ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ||
    trimmed.startsWith("//")
  ) {
    throw new RangeError("Upload path must be a relative path under /uploads/.");
  }

  const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const segments = normalized.split("/").filter((segment) => segment.length > 0);

  // Reject encoded traversal (%2e%2e), query/fragment chars, and unsafe segments.
  if (
    segments.length < 2 ||
    segments[0] !== "uploads" ||
    segments.some(
      (segment) =>
        segment === "." || segment === ".." || !SAFE_UPLOAD_SEGMENT_RE.test(segment),
    )
  ) {
    throw new RangeError("Upload path must stay within /uploads/ without traversal.");
  }

  return `/${segments.join("/")}`;
}
