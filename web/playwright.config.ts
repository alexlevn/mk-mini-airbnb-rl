import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 15_000,
  expect: {
    timeout: 5_000,
  },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // Never use bare "html" reporter: open defaults to "on-failure" and hangs unattended runs.
  reporter: [["html", { open: "never" }], ["list"]],
  use: {
    baseURL: "http://127.0.0.1:23318",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      // Exec tsx directly without an intermediate npm wrapper so SIGTERM tears down the API server cleanly without orphaning port 23319.
      command:
        "npm --prefix ../backend run db:migrate:test && cd ../backend && exec env PORT=23319 WEB_BASE_URL=http://127.0.0.1:23318 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55414/mini_airbnb_test UPLOADS_DIR=/tmp/mini-airbnb-e2e-uploads NODE_ENV=test ./node_modules/.bin/tsx apps/api/src/index.ts",
      url: "http://127.0.0.1:23319/health",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // Run against a prebuilt production server (exec without npm/npx wrapper) so hydration is fast and SIGTERM stops Next cleanly.
      command:
        "npm run build && exec env API_BASE_URL=http://127.0.0.1:23319 NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:23319 ./node_modules/.bin/next start --port 23318",
      url: "http://127.0.0.1:23318",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
