import { defineConfig } from "drizzle-kit";
import { parseConfig } from "@mini-airbnb/core";

const config = parseConfig();

export default defineConfig({
  schema: "./src/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: config.databaseUrl,
  },
});
