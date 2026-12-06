import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // Firebase Auth Emulator for the demo- project. Never a real Firebase project.
      command: "pnpm exec firebase emulators:start --only auth --project demo-lastmile",
      url: "http://127.0.0.1:9099",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: `pnpm build && pnpm start -p ${port}`,
      url: `http://localhost:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      // The browser tests run against the isolated, freshly seeded test database, never the development one.
      env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "", LASTMILE_SECURE_COOKIES: "false" },
    },
  ],
});
