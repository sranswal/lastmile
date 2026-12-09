import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/* The public entry: a product page for everyone, the demo one click away, nothing private in it. */

test("anonymous visitors see the product page, not a redirect", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: /Medicine\s*without gaps/, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Predictive Medicine Security Network").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Explore the demo" }).first()).toBeVisible();
  for (const id of ["problem", "approach", "capabilities", "demo"])
    await expect(page.locator(`#${id}`)).toBeAttached();

  // Every product screenshot actually loads.
  const images = page.locator("main img");
  await images.last().scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      images.evaluateAll((els) =>
        els.every(
          (e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0,
        ),
      ),
    )
    .toBe(true);
  expect(await images.count()).toBeGreaterThanOrEqual(3);

  await page
    .getByRole("navigation", { name: "Site" })
    .getByRole("link", { name: "Sign in" })
    .click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByRole("link", { name: "Back to home" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(errors).toEqual([]);
});

test.describe("landing accessibility", () => {
  test.use({ reducedMotion: "reduce" });
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`has no detectable violations at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual(
        [],
      );
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    });
  }
});

test("the sign-in page focuses on authentication", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create an account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Forgot password?" })).toBeVisible();
  const field = page.getByLabel("Password", { exact: true });
  await field.fill("secret-value");
  await expect(field).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Show password" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("exiting the demo returns to the landing page and ends the demo session", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore the demo" }).first().click();
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(/\/pulse$/);
  await page.getByRole("button", { name: "Exit demo" }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: /Medicine\s*without gaps/, level: 1 }),
  ).toBeVisible();
  expect((await page.context().cookies()).some((c) => c.name === "lm_guest")).toBe(false);
  await page.goto("/pulse");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("the landing page carries no session or workspace data", async ({ page }) => {
  await signIn(page, "admin@lastmile.demo");
  const res = await page.request.get("/");
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).not.toContain("admin@lastmile.demo");
  expect(html).not.toContain("Riverbend");
  expect(res.headers()["set-cookie"]).toBeUndefined();
});
