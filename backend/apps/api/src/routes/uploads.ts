import fs from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { resolveSafeUploadFilePath } from "@mini-airbnb/core";
import type { AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";

export interface UploadRouteDeps {
  readonly uploadsDir: string;
}

export function uploadRoutes(deps: UploadRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get("/*", async (c) => {
    const resolved = resolveSafeUploadFilePath(deps.uploadsDir, c.req.path);
    if (!resolved) {
      return jsonError(c, 404, "NOT_FOUND", "Resource not found.", {});
    }

    try {
      // Reject symlinks and directories with lstat, then confirm realpath stays under uploadsDir.
      const stat = await fs.lstat(resolved.absolutePath);
      if (!stat.isFile()) {
        return jsonError(c, 404, "NOT_FOUND", "Resource not found.", {});
      }

      const [realRoot, realFile] = await Promise.all([
        fs.realpath(deps.uploadsDir),
        fs.realpath(resolved.absolutePath),
      ]);
      const realRootPrefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
      if (!realFile.startsWith(realRootPrefix)) {
        return jsonError(c, 404, "NOT_FOUND", "Resource not found.", {});
      }

      const bytes = await fs.readFile(resolved.absolutePath);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "Content-Type": resolved.mimeType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      return jsonError(c, 404, "NOT_FOUND", "Resource not found.", {});
    }
  });

  return router;
}
