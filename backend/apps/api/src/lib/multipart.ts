// Reserve bounded headroom for multipart boundaries and headers when pre-checking upload size.
const MULTIPART_OVERHEAD_BYTES = 256_000;

export type MultipartFileReadResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | {
      readonly ok: false;
      readonly code: "MISSING_FILE" | "FILE_TOO_LARGE";
      readonly message: string;
      readonly details: Record<string, unknown>;
    };

function formatMaxSizeMessage(maxFileBytes: number): string {
  const maxMb = maxFileBytes / (1024 * 1024);
  if (Number.isInteger(maxMb)) {
    return `Image file must be at most ${maxMb} MB.`;
  }
  return `Image file must be at most ${maxFileBytes} bytes.`;
}

async function readBoundedBytes(
  request: Request,
  maxBytes: number,
): Promise<{ readonly ok: true; readonly bytes: Uint8Array<ArrayBuffer> } | { readonly ok: false }> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false };
    }
  }

  if (!request.body) {
    return { ok: true, bytes: new Uint8Array(0) };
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

  return { ok: true, bytes: merged };
}

export async function readBoundedMultipartFile(
  request: Request,
  fieldName: string,
  maxFileBytes: number,
): Promise<MultipartFileReadResult> {
  const contentType = request.headers.get("content-type") ?? "";
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mediaType !== "multipart/form-data") {
    return {
      ok: false,
      code: "MISSING_FILE",
      message: `Request must be multipart/form-data with a '${fieldName}' image file.`,
      details: { field: fieldName },
    };
  }

  const maxBodyBytes = maxFileBytes + MULTIPART_OVERHEAD_BYTES;
  // Bound total multipart bytes before parsing so chunked uploads without Content-Length cannot OOM.
  const boundedBody = await readBoundedBytes(request, maxBodyBytes);
  if (!boundedBody.ok) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: formatMaxSizeMessage(maxFileBytes),
      details: { maxBytes: maxFileBytes },
    };
  }

  let formData: FormData;
  try {
    formData = await new Response(boundedBody.bytes, {
      headers: { "Content-Type": contentType },
    }).formData();
  } catch {
    return {
      ok: false,
      code: "MISSING_FILE",
      message: "Failed to parse multipart/form-data upload.",
      details: { field: fieldName },
    };
  }

  const fileField = formData.get(fieldName);
  if (!(fileField instanceof Blob)) {
    return {
      ok: false,
      code: "MISSING_FILE",
      message: `Image file '${fieldName}' is required.`,
      details: { field: fieldName },
    };
  }

  if (fileField.size > maxFileBytes) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: formatMaxSizeMessage(maxFileBytes),
      details: { maxBytes: maxFileBytes },
    };
  }

  return {
    ok: true,
    bytes: new Uint8Array(await fileField.arrayBuffer()),
  };
}
