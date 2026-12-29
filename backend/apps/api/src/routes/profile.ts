import { Hono, type Context } from "hono";
import {
  MAX_AVATAR_BYTES,
  deleteLocalUploadBestEffort,
  saveLocalUpload,
  updateModeSchema,
  updateProfileSchema,
  userIdParamSchema,
} from "@mini-airbnb/core";
import {
  updateUserActiveMode,
  updateUserAvatar,
  updateUserProfile,
  type DbInstance,
} from "@mini-airbnb/db";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, toAuthUserDto, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import { assertResourceOwner } from "../middleware/ownership-guard.js";

// Reserve bounded headroom for multipart boundaries and headers when pre-checking upload size.
const MULTIPART_OVERHEAD_BYTES = 256_000;
const MAX_MULTIPART_BODY_BYTES = MAX_AVATAR_BYTES + MULTIPART_OVERHEAD_BYTES;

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

export interface ProfileRouteDeps {
  readonly db: DbInstance;
  readonly uploadsDir: string;
  readonly now?: () => Date;
}

export interface UserProfileRouteDeps {
  readonly db: DbInstance;
  readonly now?: () => Date;
}

function mapParseBodyError<T>(
  c: Context<AppEnv>,
  result: Extract<ParseBodyResult<T>, { readonly ok: false }>,
): Response {
  if (result.reason === "too_large") {
    return jsonError(c, 413, "PAYLOAD_TOO_LARGE", result.message, {});
  }
  return jsonError(c, 400, "VALIDATION_ERROR", result.message, result.details ?? {});
}

export function profileRoutes(deps: ProfileRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.get("/", requireUser, (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    return c.json({ user: authUser }, 200);
  });

  router.patch("/", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsed = await parseBody(c.req.raw, updateProfileSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const updated = await updateUserProfile(
      deps.db,
      authUser.id,
      {
        fullName: parsed.data.full_name,
        phone: parsed.data.phone,
        bio: parsed.data.bio,
      },
      getNow(),
    );

    if (!updated) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    return c.json({ user: toAuthUserDto(updated) }, 200);
  });

  router.patch("/mode", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsed = await parseBody(c.req.raw, updateModeSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const updated = await updateUserActiveMode(
      deps.db,
      authUser.id,
      parsed.data.active_mode,
      getNow(),
    );

    if (!updated) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    return c.json({ user: toAuthUserDto(updated) }, 200);
  });

  router.post("/avatar", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const contentType = c.req.header("content-type") ?? "";
    const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (mediaType !== "multipart/form-data") {
      return jsonError(
        c,
        400,
        "MISSING_FILE",
        "Request must be multipart/form-data with an 'avatar' image file.",
        { field: "avatar" },
      );
    }

    // Bound total multipart bytes before parsing so chunked uploads without Content-Length cannot OOM.
    const boundedBody = await readBoundedBytes(c.req.raw, MAX_MULTIPART_BODY_BYTES);
    if (!boundedBody.ok) {
      return jsonError(c, 400, "FILE_TOO_LARGE", "Image file must be at most 5 MB.", {
        maxBytes: MAX_AVATAR_BYTES,
      });
    }

    let formData: FormData;
    try {
      formData = await new Response(boundedBody.bytes, {
        headers: { "Content-Type": contentType },
      }).formData();
    } catch {
      return jsonError(
        c,
        400,
        "MISSING_FILE",
        "Failed to parse multipart/form-data upload.",
        { field: "avatar" },
      );
    }

    const avatarField = formData.get("avatar");
    if (!(avatarField instanceof Blob)) {
      return jsonError(c, 400, "MISSING_FILE", "Avatar image file is required.", {
        field: "avatar",
      });
    }

    if (avatarField.size > MAX_AVATAR_BYTES) {
      return jsonError(c, 400, "FILE_TOO_LARGE", "Image file must be at most 5 MB.", {
        maxBytes: MAX_AVATAR_BYTES,
      });
    }

    const bytes = new Uint8Array(await avatarField.arrayBuffer());
    const saved = await saveLocalUpload(deps.uploadsDir, "avatars", bytes);

    let updated;
    try {
      updated = await updateUserAvatar(deps.db, authUser.id, saved.relativePath, getNow());
    } catch (err) {
      // Remove the newly written file if DB persistence fails so disk never collects orphans.
      await deleteLocalUploadBestEffort(deps.uploadsDir, saved.relativePath);
      throw err;
    }

    if (!updated) {
      await deleteLocalUploadBestEffort(deps.uploadsDir, saved.relativePath);
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    if (authUser.avatar_url && authUser.avatar_url !== saved.relativePath) {
      await deleteLocalUploadBestEffort(deps.uploadsDir, authUser.avatar_url);
    }

    return c.json({ user: toAuthUserDto(updated) }, 200);
  });

  return router;
}

export function userProfileRoutes(deps: UserProfileRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.patch("/:userId/profile", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsedId = userIdParamSchema.safeParse(c.req.param("userId"));
    if (!parsedId.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid user identifier.", {
        issues: parsedId.error.issues.map((issue) => ({
          path: "userId",
          message: issue.message,
        })),
      });
    }

    // Check ownership before parsing body so unauthorized callers always receive 403.
    assertResourceOwner(authUser, parsedId.data);

    const parsed = await parseBody(c.req.raw, updateProfileSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const updated = await updateUserProfile(
      deps.db,
      parsedId.data,
      {
        fullName: parsed.data.full_name,
        phone: parsed.data.phone,
        bio: parsed.data.bio,
      },
      getNow(),
    );

    if (!updated) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    return c.json({ user: toAuthUserDto(updated) }, 200);
  });

  return router;
}
