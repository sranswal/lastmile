import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);

/*
 * Browser tests always use the Firebase Auth Emulator with a demo- project and never call Gemini,
 * whatever the local .env contains. These values are set on the test process (global setup creates
 * emulator accounts) and passed to the build and server. Non-empty values take precedence over .env.
 */
const E2E_ENV = {
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-lastmile",
  NEXT_PUBLIC_FIREBASE_API_KEY: "emulator-only",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-lastmile.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIREBASE_CLIENT_EMAIL: "unused-in-emulator-mode",
  FIREBASE_PRIVATE_KEY: "unused-in-emulator-mode",
  GEMINI_ENABLED: "false",
  LASTMILE_SECURE_COOKIES: "false",
  NEXT_DIST_DIR: ".next-e2e",
  // Guest exploration with a test-only signing key (not a secret: it signs nothing outside tests).
  GUEST_ACCESS_ENABLED: "true",
  GUEST_SESSION_SECRET: "e2e-only-guest-session-signing-key-not-secret",
};
Object.assign(process.env, E2E_ENV);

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
      env: { ...E2E_ENV, DATABASE_URL: process.env.TEST_DATABASE_URL ?? "" },
    },
  ],
});
