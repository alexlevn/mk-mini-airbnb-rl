import { timestamp } from "drizzle-orm/pg-core";

// Shared UTC timestamptz columns reused by domain tables.
export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};
