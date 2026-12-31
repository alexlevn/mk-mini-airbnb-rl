import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  DEFAULT_CONFIG,
  createMailerTransport,
  createNotificationService,
  sendBookingCancelledEmail as sendBookingCancelledEmailViaTransport,
  sendBookingCompletedEmail as sendBookingCompletedEmailViaTransport,
  sendBookingConfirmedEmail as sendBookingConfirmedEmailViaTransport,
  sendBookingDeclinedEmail as sendBookingDeclinedEmailViaTransport,
  sendBookingExpiredEmail as sendBookingExpiredEmailViaTransport,
  sendBookingRequestEmail as sendBookingRequestEmailViaTransport,
  sendNewMessageEmail as sendNewMessageEmailViaTransport,
  sendNewReviewEmail as sendNewReviewEmailViaTransport,
  sendPasswordResetEmail,
  type MailerConfig,
  type NewReviewEmailParams,
  type NotificationService,
} from "@mini-airbnb/core";
import {
  createNotification,
  type ConfirmedDatesProvider,
  type DbInstance,
} from "@mini-airbnb/db";
import { optionalUser, type AppEnv } from "./middleware/auth-guard.js";
import { handleAppError, handleNotFound } from "./middleware/error-handler.js";
import { authRoutes, type SendResetEmailFn } from "./routes/auth.js";
import {
  bookingRoutes,
  type SendBookingCancelledEmailFn,
  type SendBookingExpiredEmailFn,
  type SendBookingRequestEmailFn,
} from "./routes/bookings.js";
import { hostCalendarRoutes } from "./routes/calendar.js";
import { conversationRoutes, type SendNewMessageEmailFn } from "./routes/conversations.js";
import { favoriteRoutes } from "./routes/favorites.js";
import { healthRoutes } from "./routes/health.js";
import {
  hostBookingRoutes,
  type SendBookingConfirmedEmailFn,
  type SendBookingDeclinedEmailFn,
} from "./routes/host-bookings.js";
import {
  internalRoutes,
  type NodeEnvMode,
  type SendBookingCompletedEmailFn,
} from "./routes/internal.js";
import { hostListingRoutes, publicListingRoutes } from "./routes/listings.js";
import { notificationRoutes } from "./routes/notifications.js";
import { profileRoutes, userProfileRoutes } from "./routes/profile.js";
import { bookingReviewRoutes, hostReviewRoutes, reviewReplyRoutes } from "./routes/reviews.js";
import { uploadRoutes } from "./routes/uploads.js";

export type SendNewReviewEmailFn = (params: NewReviewEmailParams) => Promise<void>;

export interface AppDeps {
  readonly db: DbInstance;
  readonly pingDb: () => Promise<void>;
  readonly mailerConfig: MailerConfig;
  readonly corsOrigins: readonly string[];
  readonly nodeEnv?: NodeEnvMode;
  readonly webBaseUrl?: string;
  readonly uploadsDir?: string;
  readonly cookieSecure?: boolean;
  readonly sendResetEmail?: SendResetEmailFn;
  readonly sendBookingRequestEmail?: SendBookingRequestEmailFn;
  readonly sendBookingConfirmedEmail?: SendBookingConfirmedEmailFn;
  readonly sendBookingDeclinedEmail?: SendBookingDeclinedEmailFn;
  readonly sendBookingExpiredEmail?: SendBookingExpiredEmailFn;
  readonly sendBookingCancelledEmail?: SendBookingCancelledEmailFn;
  readonly sendBookingCompletedEmail?: SendBookingCompletedEmailFn;
  readonly sendNewMessageEmail?: SendNewMessageEmailFn;
  readonly sendNewReviewEmail?: SendNewReviewEmailFn;
  readonly notificationService?: NotificationService;
  readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  readonly now?: () => Date;
}

function resolveDefaultNodeEnv(): NodeEnvMode {
  const raw = process.env.NODE_ENV;
  if (raw === "production" || raw === "test" || raw === "development") {
    return raw;
  }
  return DEFAULT_CONFIG.nodeEnv;
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const allowedOrigins = new Set(deps.corsOrigins.map((origin) => origin.toLowerCase()));
  const nodeEnv = deps.nodeEnv ?? resolveDefaultNodeEnv();
  const webBaseUrl = deps.webBaseUrl ?? DEFAULT_CONFIG.webBaseUrl;
  const uploadsDir = deps.uploadsDir ?? DEFAULT_CONFIG.uploadsDir;
  const cookieSecure = deps.cookieSecure ?? false;
  const needsDefaultNotificationMailer =
    !deps.notificationService &&
    (!deps.sendBookingRequestEmail ||
      !deps.sendBookingConfirmedEmail ||
      !deps.sendBookingDeclinedEmail ||
      !deps.sendBookingExpiredEmail ||
      !deps.sendBookingCancelledEmail ||
      !deps.sendBookingCompletedEmail ||
      !deps.sendNewMessageEmail ||
      !deps.sendNewReviewEmail);
  const needsDefaultMailer = !deps.sendResetEmail || needsDefaultNotificationMailer;
  const mailerTransport = needsDefaultMailer ? createMailerTransport(deps.mailerConfig) : null;
  const sendResetEmail: SendResetEmailFn =
    deps.sendResetEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendPasswordResetEmail(mailerTransport, params);
    });
  const sendBookingRequestEmail: SendBookingRequestEmailFn =
    deps.sendBookingRequestEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendBookingRequestEmailViaTransport(mailerTransport, params);
    });
  const sendBookingConfirmedEmail: SendBookingConfirmedEmailFn =
    deps.sendBookingConfirmedEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendBookingConfirmedEmailViaTransport(mailerTransport, params);
    });
  const sendBookingDeclinedEmail: SendBookingDeclinedEmailFn =
    deps.sendBookingDeclinedEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendBookingDeclinedEmailViaTransport(mailerTransport, params);
    });
  const sendBookingExpiredEmail: SendBookingExpiredEmailFn =
    deps.sendBookingExpiredEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendBookingExpiredEmailViaTransport(mailerTransport, params);
    });
  const sendBookingCancelledEmail: SendBookingCancelledEmailFn =
    deps.sendBookingCancelledEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendBookingCancelledEmailViaTransport(mailerTransport, params);
    });
  const sendBookingCompletedEmail: SendBookingCompletedEmailFn =
    deps.sendBookingCompletedEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendBookingCompletedEmailViaTransport(mailerTransport, params);
    });
  const sendNewMessageEmail: SendNewMessageEmailFn =
    deps.sendNewMessageEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendNewMessageEmailViaTransport(mailerTransport, params);
    });
  const sendNewReviewEmail: SendNewReviewEmailFn =
    deps.sendNewReviewEmail ??
    ((params) => {
      if (!mailerTransport) {
        throw new Error("Mailer transport is not configured.");
      }
      return sendNewReviewEmailViaTransport(mailerTransport, params);
    });
  const notificationService: NotificationService =
    deps.notificationService ??
    createNotificationService({
      createNotification: async (input) => {
        await createNotification(deps.db, input);
      },
      webBaseUrl,
      emailSenders: {
        sendBookingRequestEmail,
        sendBookingConfirmedEmail,
        sendBookingDeclinedEmail,
        sendBookingExpiredEmail,
        sendBookingCancelledEmail,
        sendBookingCompletedEmail,
        sendNewMessageEmail,
        sendNewReviewEmail,
      },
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

  app.route(
    "/api/v1/bookings",
    bookingRoutes({
      db: deps.db,
      notificationService,
      confirmedDatesProvider: deps.confirmedDatesProvider,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/bookings",
    bookingReviewRoutes({
      db: deps.db,
      notificationService,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/favorites",
    favoriteRoutes({
      db: deps.db,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/reviews",
    reviewReplyRoutes({
      db: deps.db,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/host/reviews",
    hostReviewRoutes({
      db: deps.db,
    }),
  );

  app.route(
    "/api/v1/host/bookings",
    hostBookingRoutes({
      db: deps.db,
      notificationService,
      confirmedDatesProvider: deps.confirmedDatesProvider,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/conversations",
    conversationRoutes({
      db: deps.db,
      notificationService,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/notifications",
    notificationRoutes({
      db: deps.db,
      now: deps.now,
    }),
  );

  app.route(
    "/api/v1/internal",
    internalRoutes({
      db: deps.db,
      nodeEnv,
      notificationService,
      now: deps.now,
    }),
  );

  app.notFound(handleNotFound);
  app.onError(handleAppError);

  return app;
}
