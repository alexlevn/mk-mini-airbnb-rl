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
      command:
        "npm --prefix ../backend run db:migrate:test && PORT=23319 WEB_BASE_URL=http://127.0.0.1:23318 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55414/mini_airbnb_test UPLOADS_DIR=/tmp/mini-airbnb-e2e-uploads NODE_ENV=test npm --prefix ../backend run dev",
      url: "http://127.0.0.1:23319/health",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command:
        "API_BASE_URL=http://127.0.0.1:23319 NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:23319 npx next dev --port 23318",
      url: "http://127.0.0.1:23318",
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
