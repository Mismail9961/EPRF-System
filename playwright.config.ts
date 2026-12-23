import { defineConfig, devices } from "@playwright/test";

/**
 * npm run build && E2E_DATABASE_URL=postgresql://… npm run e2e
 *
 * The tests sign up companies and post to their ledgers, so they need their own
 * migrated database. DATABASE_URL is deliberately not a fallback: on a
 * developer's machine it usually points at the live one.
 */
const databaseUrl = process.env.E2E_DATABASE_URL;
if (!databaseUrl) throw new Error("Set E2E_DATABASE_URL to a throwaway, migrated Postgres database.");

const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL, actionTimeout: 10_000, navigationTimeout: 20_000, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start -p ${port}`,
    url: `${baseURL}/login`,
    // Never a server that is already running: it may be on another database.
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      DATABASE_URL: databaseUrl,
      DATABASE_URL_UNPOOLED: databaseUrl,
      BETTER_AUTH_URL: baseURL,
      NEXT_PUBLIC_APP_URL: baseURL,
      BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-1234",
      // Printed to the console, never sent.
      RESEND_API_KEY: "",
    },
  },
});
