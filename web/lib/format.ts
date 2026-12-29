const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SAFE_UPLOAD_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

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

  // Integer division/modulo prevents floating-point precision drift.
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

export function formatIsoDate(isoDate: string): string {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) {
    throw new RangeError(`Invalid ISO date format (expected YYYY-MM-DD): ${isoDate}`);
  }

  const year = Number.parseInt(match[1] ?? "", 10);
  const month = Number.parseInt(match[2] ?? "", 10);
  const day = Number.parseInt(match[3] ?? "", 10);

  const date = new Date(Date.UTC(year, month - 1, day));
  // Reject rolled-over dates such as Feb 29 on a non-leap year.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid calendar date: ${isoDate}`);
  }

  return UTC_DISPLAY_DATE_FORMATTER.format(date);
}

// Stored media paths stay relative (/uploads/...) so each platform resolves its own host.
export function resolveMediaUrl(relativePath: string, apiBaseUrl: string): string {
  const trimmedPath = relativePath.trim();
  if (
    trimmedPath.length === 0 ||
    trimmedPath.includes("\0") ||
    trimmedPath.includes("\\") ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmedPath) ||
    trimmedPath.startsWith("//")
  ) {
    throw new RangeError("Media path must be a relative path under /uploads/.");
  }

  const normalizedPath = trimmedPath.startsWith("/") ? trimmedPath : `/${trimmedPath}`;
  const segments = normalizedPath.split("/").filter((segment) => segment.length > 0);

  if (
    segments.length < 2 ||
    segments[0] !== "uploads" ||
    segments.some(
      (segment) =>
        segment === "." || segment === ".." || !SAFE_UPLOAD_SEGMENT_RE.test(segment),
    )
  ) {
    throw new RangeError("Media path must stay within /uploads/ without traversal.");
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(apiBaseUrl.trim());
  } catch {
    throw new RangeError("API base URL must be a valid HTTP(S) URL.");
  }

  if (parsedBase.protocol !== "http:" && parsedBase.protocol !== "https:") {
    throw new RangeError("API base URL must use http or https.");
  }

  const basePath = parsedBase.pathname.replace(/\/+$/, "");
  return `${parsedBase.origin}${basePath}/${segments.join("/")}`;
}
