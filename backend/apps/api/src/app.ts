import { Hono } from "hono";
import { cors } from "hono/cors";
import type { MailerConfig } from "@mini-airbnb/core";
import { handleAppError, handleNotFound } from "./middleware/error-handler.js";
import { healthRoutes } from "./routes/health.js";

export interface AppDeps {
  readonly pingDb: () => Promise<void>;
  readonly mailerConfig: MailerConfig;
  readonly corsOrigins: readonly string[];
  readonly now?: () => Date;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const allowedOrigins = new Set(deps.corsOrigins.map((origin) => origin.toLowerCase()));

  app.use(
    "*",
    cors({
      origin: (origin) => (allowedOrigins.has(origin.toLowerCase()) ? origin : null),
      credentials: true,
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
    }),
  );

  app.route(
    "/health",
    healthRoutes({
      pingDb: deps.pingDb,
      mailerConfig: deps.mailerConfig,
      now: deps.now,
    }),
  );

  app.notFound(handleNotFound);
  app.onError(handleAppError);

  return app;
}
