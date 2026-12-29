import { Hono } from "hono";
import { getMailerStatus, type MailerConfig } from "@mini-airbnb/core";
import { extractSafeDbErrorMessage } from "@mini-airbnb/db";
import { jsonError } from "../middleware/error-handler.js";

export interface HealthRouteDeps {
  readonly pingDb: () => Promise<void>;
  readonly mailerConfig: MailerConfig;
  readonly now?: () => Date;
}

export function healthRoutes(deps: HealthRouteDeps): Hono {
  const router = new Hono();
  const getNow = deps.now ?? (() => new Date());

  router.get("/", async (c) => {
    try {
      await deps.pingDb();
    } catch (err) {
      console.error("[health] database check failed:", extractSafeDbErrorMessage(err));
      return jsonError(
        c,
        503,
        "SERVICE_UNAVAILABLE",
        "Database connection is unavailable.",
        {},
      );
    }

    return c.json(
      {
        status: "ok" as const,
        database: "connected" as const,
        mailer: getMailerStatus(deps.mailerConfig),
        timestamp: getNow().toISOString(),
      },
      200,
    );
  });

  return router;
}
