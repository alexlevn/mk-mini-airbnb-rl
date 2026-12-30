import fs from "node:fs";
import { serve } from "@hono/node-server";
import {
  createMailerTransport,
  parseConfig,
  sendBookingCompletedEmail,
  sendBookingExpiredEmail,
  startPeriodicMaintenanceJob,
  type BookingCompletedEmailParams,
  type BookingExpiredEmailParams,
} from "@mini-airbnb/core";
import { createDbPool, pingDatabase } from "@mini-airbnb/db";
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
const maintenanceMailerTransport = createMailerTransport(mailerConfig);
const sendExpiredEmail = (params: BookingExpiredEmailParams): Promise<void> =>
  sendBookingExpiredEmail(maintenanceMailerTransport, params);
const sendCompletedEmail = (params: BookingCompletedEmailParams): Promise<void> =>
  sendBookingCompletedEmail(maintenanceMailerTransport, params);

const app = createApp({
  db,
  pingDb: () => pingDatabase(db),
  mailerConfig,
  corsOrigins: config.corsOrigins,
  nodeEnv: config.nodeEnv,
  webBaseUrl: config.webBaseUrl,
  uploadsDir: config.uploadsDir,
  cookieSecure: config.nodeEnv === "production",
  sendBookingExpiredEmail: sendExpiredEmail,
  sendBookingCompletedEmail: sendCompletedEmail,
});

const maintenanceJob = startPeriodicMaintenanceJob({
  intervalMs: config.maintenanceIntervalMs,
  run: (now) =>
    runMaintenanceOnce(
      {
        db,
        webBaseUrl: config.webBaseUrl,
        sendBookingExpiredEmail: sendExpiredEmail,
        sendBookingCompletedEmail: sendCompletedEmail,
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
