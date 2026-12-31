import fs from "node:fs";
import { serve } from "@hono/node-server";
import {
  createMailerTransport,
  createNotificationService,
  parseConfig,
  sendBookingCancelledEmail,
  sendBookingCompletedEmail,
  sendBookingConfirmedEmail,
  sendBookingDeclinedEmail,
  sendBookingExpiredEmail,
  sendBookingRequestEmail,
  sendNewMessageEmail,
  sendNewReviewEmail,
  sendPasswordResetEmail,
  startPeriodicMaintenanceJob,
} from "@mini-airbnb/core";
import { createDbPool, createNotification, pingDatabase } from "@mini-airbnb/db";
import { createApp } from "./app.js";
import { runMaintenanceOnce } from "./routes/internal.js";

const SHUTDOWN_TIMEOUT_MS = 5_000;

const config = parseConfig();
// Create local uploads root on boot without committing generated files to git.
fs.mkdirSync(config.uploadsDir, { recursive: true });

// Pool connects lazily so the HTTP server boots even if Postgres is momentarily restarting.
const { pool, db } = createDbPool(config.databaseUrl);
const mailerConfig = {
  host: config.smtpHost,
  port: config.smtpPort,
};
const mailerTransport = createMailerTransport(mailerConfig);
const notificationService = createNotificationService({
  createNotification: async (input) => {
    await createNotification(db, input);
  },
  webBaseUrl: config.webBaseUrl,
  emailSenders: {
    sendBookingRequestEmail: (params) => sendBookingRequestEmail(mailerTransport, params),
    sendBookingConfirmedEmail: (params) => sendBookingConfirmedEmail(mailerTransport, params),
    sendBookingDeclinedEmail: (params) => sendBookingDeclinedEmail(mailerTransport, params),
    sendBookingExpiredEmail: (params) => sendBookingExpiredEmail(mailerTransport, params),
    sendBookingCancelledEmail: (params) => sendBookingCancelledEmail(mailerTransport, params),
    sendBookingCompletedEmail: (params) => sendBookingCompletedEmail(mailerTransport, params),
    sendNewMessageEmail: (params) => sendNewMessageEmail(mailerTransport, params),
    sendNewReviewEmail: (params) => sendNewReviewEmail(mailerTransport, params),
  },
});

const app = createApp({
  db,
  pingDb: () => pingDatabase(db),
  mailerConfig,
  corsOrigins: config.corsOrigins,
  nodeEnv: config.nodeEnv,
  webBaseUrl: config.webBaseUrl,
  uploadsDir: config.uploadsDir,
  cookieSecure: config.nodeEnv === "production",
  sendResetEmail: (params) => sendPasswordResetEmail(mailerTransport, params),
  notificationService,
});

const maintenanceJob = startPeriodicMaintenanceJob({
  intervalMs: config.maintenanceIntervalMs,
  run: (now) =>
    runMaintenanceOnce(
      {
        db,
        notificationService,
      },
      now,
    ),
  onError: (err) => {
    console.error(
      "[api] maintenance job error:",
      err instanceof Error ? err.message : "unknown error",
    );
  },
});

const server = serve(
  {
    fetch: app.fetch,
    port: config.port,
  },
  (info) => {
    console.log(`[api] listening on http://127.0.0.1:${info.port}`);
  },
);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[api] received ${signal}, shutting down...`);
  maintenanceJob.stop();

  const forceExitTimer = setTimeout(() => {
    console.error("[api] forced shutdown after timeout.");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
      // Release idle HTTP/1.1 keep-alive sockets immediately so SIGTERM exits promptly instead of waiting out keepAliveTimeout.
      if ("closeIdleConnections" in server && typeof server.closeIdleConnections === "function") {
        server.closeIdleConnections();
      }
    });
    await pool.end();
    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (err) {
    clearTimeout(forceExitTimer);
    console.error("[api] shutdown error:", err instanceof Error ? err.message : "unknown error");
    process.exit(1);
  }
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
