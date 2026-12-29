import { parseConfig } from "@mini-airbnb/core";
import { createDbPool, extractSafeDbErrorMessage, pingDatabase } from "./client.js";

async function main(): Promise<void> {
  const config = parseConfig();
  const { pool, db } = createDbPool(config.databaseUrl, { max: 2 });

  try {
    await pingDatabase(db);
    console.log("[db:seed] database reachable; no domain tables to seed yet (idempotent no-op).");
  } catch (err) {
    console.error("[db:seed] failed:", extractSafeDbErrorMessage(err));
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

await main();
