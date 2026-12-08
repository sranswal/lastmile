import { expect, type Page } from "@playwright/test";
import { DEMO_PASSWORD } from "../../src/seed/demo-users";

/** Signs in through the real sign-in form against the Auth Emulator. */
export async function signIn(page: Page, email = "admin@lastmile.demo") {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}
