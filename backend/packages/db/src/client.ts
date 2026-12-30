import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

// Keep PostgreSQL DATE values as raw "YYYY-MM-DD" strings so pg never shifts dates into local timezone.
pg.types.setTypeParser(pg.types.builtins.DATE, (val) => val);

export type DbInstance = NodePgDatabase<typeof schema>;
export type DbTransaction = Parameters<Parameters<DbInstance["transaction"]>[0]>[0];
export type Database = DbInstance | DbTransaction;

export interface DbPoolOptions {
  readonly max?: number;
  readonly connectionTimeoutMillis?: number;
  readonly queryTimeoutMillis?: number;
}

export interface DbConnection {
  readonly pool: pg.Pool;
  readonly db: DbInstance;
}

export function createDbPool(
  connectionString: string,
  options: DbPoolOptions = {},
): DbConnection {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
    query_timeout: options.queryTimeoutMillis ?? 10_000,
    options: "-c timezone=UTC",
  });

  // Prevent Node from crashing when an idle PostgreSQL connection drops.
  pool.on("error", (err) => {
    console.error("[db] unexpected idle pool error:", err.message);
  });

  const db = drizzle(pool, { schema });
  return { pool, db };
}

export async function pingDatabase(db: Database): Promise<void> {
  await db.execute(sql`SELECT 1`);
}

interface ErrorWithCause {
  readonly code?: unknown;
  readonly message?: unknown;
  readonly cause?: unknown;
}

function asErrorRecord(err: unknown): ErrorWithCause | undefined {
  if (typeof err === "object" && err !== null) {
    return err;
  }
  return undefined;
}

// Drizzle wraps pg errors inside `cause`; inspect `cause` first so ORM SQL text is never logged.
export function extractPgErrorCode(err: unknown): string | undefined {
  const record = asErrorRecord(err);
  if (!record) {
    return undefined;
  }
  const cause = asErrorRecord(record.cause);
  if (cause && typeof cause.code === "string") {
    return cause.code;
  }
  return typeof record.code === "string" ? record.code : undefined;
}

export function extractSafeDbErrorMessage(err: unknown): string {
  const record = asErrorRecord(err);
  if (!record) {
    return "Unknown database error";
  }
  const cause = asErrorRecord(record.cause);
  if (
    cause &&
    typeof cause.message === "string" &&
    cause.message.length > 0 &&
    !cause.message.startsWith("Failed query:")
  ) {
    return cause.message;
  }
  if (err instanceof Error && !err.message.startsWith("Failed query:")) {
    return err.message;
  }
  return "Database query failed";
}
