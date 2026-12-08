import { expect, test } from "@playwright/test";
import { signIn, signOut } from "./helpers";

test.describe("authentication and access", () => {
  test("redirects signed-out visitors to sign-in", async ({ page }) => {
    for (const path of ["/pulse", "/foresight", "/lifeline"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in$/);
    }
  });

  test("rejects a wrong password", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill("admin@lastmile.demo");
    await page.getByLabel("Password", { exact: true }).fill("not-the-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test("shows the signed-in user and simulated workspace, and signs out", async ({ page }) => {
    await signIn(page, "analyst@lastmile.demo");
    await expect(page.getByText("analyst@lastmile.demo").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Read-only analyst").filter({ visible: true })).toBeVisible();
    await expect(page.getByText(/Exploration workspace/).first()).toBeVisible();
    await signOut(page);
    await page.goto("/pulse");
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test("does not offer workflow actions to a read-only analyst", async ({ page }) => {
    await signIn(page, "analyst@lastmile.demo");
    await page.goto("/lifeline");
    await expect(page.getByRole("button", { name: "Submit for approval" })).toHaveCount(0);
  });

  test("refuses session creation from another origin", async ({ request }) => {
    const res = await request.post("/api/auth/session", {
      data: { idToken: "x" },
      headers: { origin: "https://attacker.example" },
    });
    expect(res.status()).toBe(403);
  });
});
