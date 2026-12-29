import fs from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { parseConfig } from "@mini-airbnb/core";
import { createDbPool, extractSafeDbErrorMessage } from "./client.js";

function resolveMigrationsFolder(): string {
  const fromSrc = path.resolve(import.meta.dirname, "../drizzle");
  if (fs.existsSync(fromSrc)) {
    return fromSrc;
  }
  return path.resolve(import.meta.dirname, "../../drizzle");
}

async function main(): Promise<void> {
  const isTest = process.argv.includes("--test");
  const config = parseConfig();
  const targetUrl = isTest ? config.testDatabaseUrl : config.databaseUrl;
  const targetLabel = isTest ? "test" : "dev";
  const migrationsFolder = resolveMigrationsFolder();

  const { pool, db } = createDbPool(targetUrl, { max: 2 });
  try {
    await migrate(db, { migrationsFolder });
    console.log(`[db:migrate] applied migrations to ${targetLabel} database.`);
  } catch (err) {
    console.error(`[db:migrate] failed (${targetLabel}):`, extractSafeDbErrorMessage(err));
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

await main();
