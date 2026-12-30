import type { ZodType } from "zod";

const DEFAULT_MAX_JSON_BYTES = 1_048_576;

export interface ParseBodyOptions {
  readonly maxBytes?: number;
}

export type ParseBodyResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly reason: "json" | "schema" | "too_large";
      readonly message: string;
      readonly details?: Record<string, unknown>;
    };

async function readBoundedText(
  request: Request,
  maxBytes: number,
): Promise<{ readonly ok: true; readonly text: string } | { readonly ok: false }> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false };
    }
  }

  if (!request.body) {
    return { ok: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) {
        break;
      }
      const chunk: unknown = step.value;
      if (!(chunk instanceof Uint8Array)) {
        await reader.cancel();
        return { ok: false };
      }
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false };
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder().decode(merged) };
}

function validateParsedJson<T>(
  raw: unknown,
  schema: ZodType<T>,
): ParseBodyResult<T> {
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

export async function parseBody<T>(
  request: Request,
  schema: ZodType<T>,
  options: ParseBodyOptions = {},
): Promise<ParseBodyResult<T>> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_JSON_BYTES;
  const bounded = await readBoundedText(request, maxBytes);
  if (!bounded.ok) {
    return {
      ok: false,
      reason: "too_large",
      message: "Request body exceeds maximum allowed size.",
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(bounded.text);
  } catch {
    return {
      ok: false,
      reason: "json",
      message: "Request body must be valid JSON.",
    };
  }

  return validateParsedJson(raw, schema);
}

export async function parseOptionalBody<T>(
  request: Request,
  schema: ZodType<T>,
  options: ParseBodyOptions = {},
): Promise<ParseBodyResult<T>> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_JSON_BYTES;
  const bounded = await readBoundedText(request, maxBytes);
  if (!bounded.ok) {
    return {
      ok: false,
      reason: "too_large",
      message: "Request body exceeds maximum allowed size.",
    };
  }

  let raw: unknown;
  if (bounded.text.trim().length === 0) {
    raw = {};
  } else {
    try {
      raw = JSON.parse(bounded.text);
    } catch {
      return {
        ok: false,
        reason: "json",
        message: "Request body must be valid JSON.",
      };
    }
  }

  return validateParsedJson(raw, schema);
}
