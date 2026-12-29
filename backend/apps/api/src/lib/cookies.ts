import { SESSION_COOKIE_NAME } from "@mini-airbnb/core";

export interface SessionCookieOptions {
  readonly maxAgeSeconds: number;
  readonly secure?: boolean;
}

export interface ClearSessionCookieOptions {
  readonly secure?: boolean;
}

export function parseSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const segment of cookieHeader.split(";")) {
    const separatorIndex = segment.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const name = segment.slice(0, separatorIndex).trim();
    if (name !== SESSION_COOKIE_NAME) {
      continue;
    }

    const rawValue = segment.slice(separatorIndex + 1).trim();
    if (rawValue.length === 0) {
      continue;
    }

    try {
      const decoded = decodeURIComponent(rawValue);
      if (decoded.length > 0) {
        return decoded;
      }
    } catch {
      return rawValue;
    }
  }

  return null;
}

export function buildSessionSetCookieHeader(
  token: string,
  options: SessionCookieOptions,
): string {
  const maxAge = Math.max(0, Math.floor(options.maxAgeSeconds));
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${maxAge}`,
  ];

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

export function buildClearSessionCookieHeader(options: ClearSessionCookieOptions = {}): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}
