import type { ZodType } from "zod";

export type ParseBodyResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly reason: "json" | "schema";
      readonly message: string;
      readonly details?: Record<string, unknown>;
    };

export async function parseBody<T>(
  request: Request,
  schema: ZodType<T>,
): Promise<ParseBodyResult<T>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      reason: "json",
      message: "Request body must be valid JSON.",
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "schema",
      message: "Request body failed validation.",
      details: {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    };
  }

  return {
    ok: true,
    data: parsed.data,
  };
}
