export {
  createDbPool,
  extractPgErrorCode,
  extractSafeDbErrorMessage,
  pingDatabase,
  type Database,
  type DbConnection,
  type DbInstance,
  type DbPoolOptions,
  type DbTransaction,
} from "./client.js";
export * as schema from "./schema.js";
export { timestamps } from "./schema.js";
