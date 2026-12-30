import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  DEFAULT_CONFIG,
  createMailerTransport,
  sendPasswordResetEmail,
  type MailerConfig,
} from "@mini-airbnb/core";
import type { ConfirmedDatesProvider, DbInstance } from "@mini-airbnb/db";
import { optionalUser, type AppEnv } from "./middleware/auth-guard.js";
import { handleAppError, handleNotFound } from "./middleware/error-handler.js";
import { authRoutes, type SendResetEmailFn } from "./routes/auth.js";
import { hostCalendarRoutes } from "./routes/calendar.js";
import { healthRoutes } from "./routes/health.js";
import { hostListingRoutes, publicListingRoutes } from "./routes/listings.js";
import { profileRoutes, userProfileRoutes } from "./routes/profile.js";
import { uploadRoutes } from "./routes/uploads.js";

export interface AppDeps {
  readonly db: DbInstance;
  readonly pingDb: () => Promise<void>;
  readonly mailerConfig: MailerConfig;
  readonly corsOrigins: readonly string[];
  readonly webBaseUrl?: string;
  readonly uploadsDir?: string;
  readonly cookieSecure?: boolean;
  readonly sendResetEmail?: SendResetEmailFn;
  readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  readonly now?: () => Date;
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const allowedOrigins = new Set(deps.corsOrigins.map((origin) => origin.toLowerCase()));
  const webBaseUrl = deps.webBaseUrl ?? DEFAULT_CONFIG.webBaseUrl;
  const uploadsDir = deps.uploadsDir ?? DEFAULT_CONFIG.uploadsDir;
  const cookieSecure = deps.cookieSecure ?? false;
  const mailerTransport = deps.sendResetEmail ? null : createMailerTransport(deps.mailerConfig);
  const sendResetEmail: SendResetEmailFn =
    deps.sendResetEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendPasswordResetEmail(mailerTransport, params);
    });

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

  app.route("/uploads", uploadRoutes({ uploadsDir }));

  app.use(
    "/api/v1/*",
    optionalUser({
      db: deps.db,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/auth",
    authRoutes({
      db: deps.db,
      webBaseUrl,
      cookieSecure,
      sendResetEmail,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/profile",
    profileRoutes({
      db: deps.db,
      uploadsDir,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/users",
    userProfileRoutes({
      db: deps.db,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/host/listings",
    hostListingRoutes({
      db: deps.db,
      uploadsDir,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/host/listings",
    hostCalendarRoutes({
      db: deps.db,
      confirmedDatesProvider: deps.confirmedDatesProvider,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/listings",
    publicListingRoutes({
      db: deps.db,
      confirmedDatesProvider: deps.confirmedDatesProvider,
      now: deps.now,
    }),
  );

  app.notFound(handleNotFound);
  app.onError(handleAppError);

  return app;
}
