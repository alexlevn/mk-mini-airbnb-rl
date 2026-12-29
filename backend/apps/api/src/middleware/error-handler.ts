import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { isAppError, toErrorEnvelope, type ErrorDetails } from "@mini-airbnb/core";
import { extractSafeDbErrorMessage } from "@mini-airbnb/db";

export function jsonError(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  details: ErrorDetails = {},
): Response {
  return c.json(toErrorEnvelope(code, message, details), status);
}

export function handleAppError(err: Error, c: Context): Response {
  if (isAppError(err)) {
    return jsonError(
      c,
      err.statusCode as ContentfulStatusCode,
      err.code,
      err.message,
      err.details,
    );
  }

  // Never log raw ORM error objects or expose stack traces in HTTP responses.
  console.error("[api] unhandled error:", extractSafeDbErrorMessage(err));
  return jsonError(
    c,
    500,
    "INTERNAL_SERVER_ERROR",
    "An unexpected error occurred.",
    {},
  );
}

export function handleNotFound(c: Context): Response {
  return jsonError(c, 404, "NOT_FOUND", "Resource not found.", {});
}
