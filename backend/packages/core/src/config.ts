import path from "node:path";
import { z } from "zod";

// Fallback handles CJS config loaders (such as drizzle-kit) where import.meta.dirname is undefined.
function resolveDefaultUploadsDir(): string {
  if (typeof import.meta.dirname === "string" && import.meta.dirname.length > 0) {
    return path.resolve(import.meta.dirname, "../../../uploads");
  }
  return path.resolve(process.cwd(), "uploads");
}

export const DEFAULT_CONFIG = {
  nodeEnv: "development",
  port: 23313,
  databaseUrl: "postgresql://postgres:postgres@127.0.0.1:55414/mini_airbnb",
  testDatabaseUrl: "postgresql://postgres:postgres@127.0.0.1:55414/mini_airbnb_test",
  smtpHost: "127.0.0.1",
  smtpPort: 11414,
  mailpitApiUrl: "http://127.0.0.1:18414",
  webBaseUrl: "http://localhost:3514",
  uploadsDir: resolveDefaultUploadsDir(),
  maintenanceIntervalMs: 60_000,
  corsOrigins: [
    "http://localhost:3514",
    "http://127.0.0.1:3514",
    "http://localhost:23318",
    "http://127.0.0.1:23318",
  ] as readonly string[],
} as const;

export interface AppConfig {
  readonly nodeEnv: "development" | "test" | "production";
  readonly port: number;
  readonly databaseUrl: string;
  readonly testDatabaseUrl: string;
  readonly smtpHost: string;
  readonly smtpPort: number;
  readonly mailpitApiUrl: string;
  readonly webBaseUrl: string;
  readonly uploadsDir: string;
  readonly maintenanceIntervalMs: number;
  readonly corsOrigins: readonly string[];
}

// Docker env files can keep inline "# comment" suffixes; strip them before parsing.
function normalizeEnvString(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const withoutComment = raw.replace(/\s+#.*$/, "").trim();
  return withoutComment.length === 0 ? undefined : withoutComment;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const normalized = normalizeEnvString(raw);
  if (normalized === undefined) {
    return fallback;
  }
  return normalized.replace(/\/+$/, "");
}

function parsePortValue(raw: string | undefined, fallback: number): number | undefined {
  const normalized = normalizeEnvString(raw);
  if (normalized === undefined) {
    return fallback;
  }
  if (!/^\d+$/.test(normalized)) {
    return Number.NaN;
  }
  return Number.parseInt(normalized, 10);
}

function parseNonNegativeIntValue(raw: string | undefined, fallback: number): number {
  const normalized = normalizeEnvString(raw);
  if (normalized === undefined) {
    return fallback;
  }
  if (!/^\d+$/.test(normalized)) {
    return Number.NaN;
  }
  return Number.parseInt(normalized, 10);
}

function parseOriginList(raw: string | undefined): readonly string[] {
  const normalized = normalizeEnvString(raw);
  if (normalized === undefined) {
    return DEFAULT_CONFIG.corsOrigins;
  }
  const origins = normalized
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
  return origins.length > 0 ? Array.from(new Set(origins)) : DEFAULT_CONFIG.corsOrigins;
}

const portSchema = z.number().int().min(1).max(65535);
const urlSchema = z.string().url();
const httpUrlSchema = z
  .string()
  .url()
  .refine((v) => v.startsWith("http://") || v.startsWith("https://"));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  PORT: portSchema,
  DATABASE_URL: z.string().min(1).refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://")),
  TEST_DATABASE_URL: z.string().min(1).refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://")),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: portSchema,
  MAILPIT_API_URL: urlSchema,
  WEB_BASE_URL: httpUrlSchema,
  UPLOADS_DIR: z.string().min(1),
  // Bound to 32-bit signed int max so setInterval never overflows to 1ms.
  MAINTENANCE_INTERVAL_MS: z.number().int().min(0).max(2_147_483_647),
  CORS_ORIGINS: z.array(urlSchema).min(1),
});

export function parseConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawUploadsDir = normalizeEnvString(env.UPLOADS_DIR);
  const candidate = {
    NODE_ENV: normalizeEnvString(env.NODE_ENV) ?? DEFAULT_CONFIG.nodeEnv,
    PORT: parsePortValue(env.PORT, DEFAULT_CONFIG.port),
    DATABASE_URL: normalizeEnvString(env.DATABASE_URL) ?? DEFAULT_CONFIG.databaseUrl,
    TEST_DATABASE_URL: normalizeEnvString(env.TEST_DATABASE_URL) ?? DEFAULT_CONFIG.testDatabaseUrl,
    SMTP_HOST: normalizeEnvString(env.SMTP_HOST) ?? DEFAULT_CONFIG.smtpHost,
    SMTP_PORT: parsePortValue(env.SMTP_PORT, DEFAULT_CONFIG.smtpPort),
    MAILPIT_API_URL: normalizeEnvString(env.MAILPIT_API_URL) ?? DEFAULT_CONFIG.mailpitApiUrl,
    WEB_BASE_URL: normalizeBaseUrl(env.WEB_BASE_URL, DEFAULT_CONFIG.webBaseUrl),
    UPLOADS_DIR: rawUploadsDir !== undefined ? path.resolve(rawUploadsDir) : DEFAULT_CONFIG.uploadsDir,
    MAINTENANCE_INTERVAL_MS: parseNonNegativeIntValue(
      env.MAINTENANCE_INTERVAL_MS,
      DEFAULT_CONFIG.maintenanceIntervalMs,
    ),
    CORS_ORIGINS: parseOriginList(env.CORS_ORIGINS),
  };

  const parsed = envSchema.safeParse(candidate);
  if (!parsed.success) {
    // Only report invalid variable names, never their values (which may contain credentials).
    const invalidVars = Array.from(
      new Set(
        parsed.error.issues
          .map((issue) => String(issue.path[0] ?? "UNKNOWN"))
          .filter((name) => name.length > 0),
      ),
    );
    throw new Error(`Invalid environment configuration: ${invalidVars.join(", ")}`);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    databaseUrl: parsed.data.DATABASE_URL,
    testDatabaseUrl: parsed.data.TEST_DATABASE_URL,
    smtpHost: parsed.data.SMTP_HOST,
    smtpPort: parsed.data.SMTP_PORT,
    mailpitApiUrl: parsed.data.MAILPIT_API_URL,
    webBaseUrl: parsed.data.WEB_BASE_URL,
    uploadsDir: parsed.data.UPLOADS_DIR,
    maintenanceIntervalMs: parsed.data.MAINTENANCE_INTERVAL_MS,
    corsOrigins: parsed.data.CORS_ORIGINS,
  };
}
