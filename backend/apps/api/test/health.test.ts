import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import YAML from "yaml";
import { z } from "zod";
import { AppError, parseConfig } from "@mini-airbnb/core";
import { createDbPool, pingDatabase } from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import { parseBody } from "../src/lib/parse-body.js";

interface OpenApiSchemaObject {
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
}

interface OpenApiDoc {
  readonly paths: {
    readonly "/health": {
      readonly get: {
        readonly responses: Record<string, unknown>;
      };
    };
  };
  readonly components: {
    readonly schemas: {
      readonly HealthResponse: OpenApiSchemaObject;
      readonly MailerStatus: OpenApiSchemaObject;
      readonly ErrorResponse: OpenApiSchemaObject;
      readonly ErrorDetail: OpenApiSchemaObject;
    };
  };
}

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 4 });

afterAll(async () => {
  await pool.end();
});

function loadOpenApiContract(): OpenApiDoc {
  const contractPath = path.resolve(import.meta.dirname, "../../../../contracts/openapi.yaml");
  const raw = fs.readFileSync(contractPath, "utf8");
  return YAML.parse(raw) as OpenApiDoc;
}

describe("GET /health & error envelope (integration against mini_airbnb_test)", () => {
  it("returns 200 connected status against real PostgreSQL test DB and matches OpenAPI contract", async () => {
    const fixedNow = new Date("2026-12-29T12:00:00.000Z");
    const app = createApp({
      db,
      pingDb: () => pingDatabase(db),
      mailerConfig: { host: config.smtpHost, port: config.smtpPort },
      corsOrigins: config.corsOrigins,
      now: () => fixedNow,
    });

    const response = await app.request("/health");
    expect(response.status).toBe(200);

    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({
      status: "ok",
      database: "connected",
      mailer: {
        configured: true,
        host: config.smtpHost,
        port: config.smtpPort,
      },
      timestamp: "2026-12-29T12:00:00.000Z",
    });

    const contract = loadOpenApiContract();
    const healthSchema = contract.components.schemas.HealthResponse;
    const mailerSchema = contract.components.schemas.MailerStatus;
    expect(Object.keys(body).sort()).toEqual([...(healthSchema.required ?? [])].sort());
    const mailer = body.mailer as Record<string, unknown>;
    expect(Object.keys(mailer).sort()).toEqual([...(mailerSchema.required ?? [])].sort());
  });

  it("verifies btree_gist extension is installed in mini_airbnb_test by migration", async () => {
    const result = await db.execute(
      sql`SELECT extname FROM pg_extension WHERE extname = 'btree_gist'`,
    );
    expect(result.rows).toEqual([{ extname: "btree_gist" }]);
  });

  it("returns 503 ErrorResponse without leaking DB error details when pingDb fails", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const app = createApp({
        db,
        pingDb: () =>
          Promise.reject(
            new Error("Failed query: SELECT * FROM users WHERE secret_token = 'tok_123'"),
          ),
        mailerConfig: { host: config.smtpHost, port: config.smtpPort },
        corsOrigins: config.corsOrigins,
      });

      const response = await app.request("/health");
      expect(response.status).toBe(503);

      const body = (await response.json()) as {
        error: { code: string; message: string; details: Record<string, unknown> };
      };
      expect(body).toEqual({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Database connection is unavailable.",
          details: {},
        },
      });
      expect(JSON.stringify(body)).not.toContain("tok_123");

      const contract = loadOpenApiContract();
      expect(Object.keys(body)).toEqual([...(contract.components.schemas.ErrorResponse.required ?? [])]);
      const allowedDetailKeys = Object.keys(contract.components.schemas.ErrorDetail.properties ?? {});
      for (const key of Object.keys(body.error)) {
        expect(allowedDetailKeys).toContain(key);
      }
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("returns 404 NOT_FOUND envelope for unknown routes", async () => {
    const app = createApp({
      db,
      pingDb: () => pingDatabase(db),
      mailerConfig: { host: config.smtpHost, port: config.smtpPort },
      corsOrigins: config.corsOrigins,
    });

    const response = await app.request("/does-not-exist");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found.",
        details: {},
      },
    });
  });

  it("maps AppError and masks unexpected errors in global onError handler", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const app = createApp({
        db,
        pingDb: () => pingDatabase(db),
        mailerConfig: { host: config.smtpHost, port: config.smtpPort },
        corsOrigins: config.corsOrigins,
      });
      app.get("/test-app-error", () => {
        throw new AppError(409, "BOOKING_CONFLICT", "Selected dates are no longer available.", {
          field: "check_in",
        });
      });
      app.get("/test-unexpected", () => {
        throw new Error("Failed query: SELECT 1 -- sensitive_param=abc");
      });

      const appErrResponse = await app.request("/test-app-error");
      expect(appErrResponse.status).toBe(409);
      expect(await appErrResponse.json()).toEqual({
        error: {
          code: "BOOKING_CONFLICT",
          message: "Selected dates are no longer available.",
          details: { field: "check_in" },
        },
      });

      const unexpectedResponse = await app.request("/test-unexpected");
      expect(unexpectedResponse.status).toBe(500);
      const unexpectedBody = (await unexpectedResponse.json()) as Record<string, unknown>;
      expect(unexpectedBody).toEqual({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred.",
          details: {},
        },
      });
      expect(JSON.stringify(unexpectedBody)).not.toContain("sensitive_param");
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("allows configured local web and E2E CORS origins with credentials and blocks others", async () => {
    const app = createApp({
      db,
      pingDb: () => pingDatabase(db),
      mailerConfig: { host: config.smtpHost, port: config.smtpPort },
      corsOrigins: config.corsOrigins,
    });

    const allowed = await app.request("/health", {
      headers: { Origin: "http://localhost:3514" },
    });
    expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:3514");
    expect(allowed.headers.get("access-control-allow-credentials")).toBe("true");

    const allowedE2e = await app.request("/health", {
      headers: { Origin: "http://127.0.0.1:23318" },
    });
    expect(allowedE2e.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:23318");

    const blocked = await app.request("/health", {
      headers: { Origin: "http://evil.example.com" },
    });
    expect(blocked.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("parseBody", () => {
  const sampleSchema = z.object({
    nights: z.number().int().min(1),
  });

  it("parses valid JSON matching the schema", async () => {
    const req = new Request("http://localhost/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nights: 3 }),
    });
    expect(await parseBody(req, sampleSchema)).toEqual({ ok: true, data: { nights: 3 } });
  });

  it("returns reason=json for malformed JSON", async () => {
    const req = new Request("http://localhost/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    const result = await parseBody(req, sampleSchema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("json");
    }
  });

  it("returns reason=schema for schema validation failures", async () => {
    const req = new Request("http://localhost/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nights: 0 }),
    });
    const result = await parseBody(req, sampleSchema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("schema");
    }
  });

  it("returns reason=too_large when payload exceeds maxBytes", async () => {
    const req = new Request("http://localhost/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nights: 3, extra: "x".repeat(256) }),
    });
    const result = await parseBody(req, sampleSchema, { maxBytes: 64 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("too_large");
    }
  });
});
