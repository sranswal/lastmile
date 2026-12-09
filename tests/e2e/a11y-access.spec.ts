import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { adminAuth } from "../../src/server/auth/admin-core";
import { DEMO_PASSWORD } from "../../src/seed/demo-users";
import { signIn } from "./helpers";

/* WCAG 2 A and AA checks (axe-core) for the entry, access, and administration pages. */

async function noViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
}

test("sign-in, account creation, and password reset are accessible", async ({ page }) => {
  await page.goto("/sign-in");
  await noViolations(page);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await noViolations(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
  await noViolations(page);
});

test("the access page for a verified account without membership is accessible", async ({
  page,
}) => {
  const email = `a11y-${Date.now()}@example.test`;
  await adminAuth().createUser({ email, password: DEMO_PASSWORD, emailVerified: true });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Get access to LASTMILE" })).toBeVisible({
    timeout: 20_000,
  });
  await noViolations(page);
});

test("members, admin, and policy pages are accessible", async ({ page }) => {
  await signIn(page, "admin@lastmile.demo");
  for (const path of ["/members", "/admin", "/admin/policy"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noViolations(page);
  }
});
