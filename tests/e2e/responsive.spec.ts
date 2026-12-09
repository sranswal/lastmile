import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test.describe("mobile navigation", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows content first and opens the navigation in an accessible drawer", async ({ page }) => {
    await page.goto("/pulse");
    const menu = page.getByRole("button", { name: "Menu" });
    await expect(menu).toBeVisible();
    // Content is reachable on the first screen; the sidebar is not in the way.
    const heading = page.getByRole("heading", { name: "Pulse", level: 1 });
    await expect(heading).toBeInViewport();
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeHidden();

    await menu.click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link", { name: /Lifeline/ })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Sign out" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();

    await menu.click();
    await drawer.getByRole("link", { name: /Foresight/ }).click();
    await expect(page).toHaveURL(/\/foresight$/);
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("heading", { name: "Foresight", level: 1 })).toBeInViewport();
  });

  for (const path of [
    "/pulse",
    "/lifeline",
    "/source",
    "/foresight/SIM-CHC1/OXY",
    "/network",
    "/admin",
  ]) {
    test(`has no horizontal overflow on ${path}`, async ({ page }) => {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    });
  }

  test("the open drawer has no detectable accessibility violations", async ({ page }) => {
    await page.goto("/pulse");
    await page.getByRole("button", { name: "Menu" }).click();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 100)}`)).toEqual([]);
  });
});

test("forecast pages hydrate without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
  for (const path of [
    "/foresight/SIM-CHC1/OXY",
    "/foresight/SIM-PHC2/PCM",
    "/foresight/SIM-CHC3/OXY",
    "/foresight/SIM-DH/PCM",
    "/foresight/SIM-PHC1/FEF",
  ]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(errors).toEqual([]);
});

test("long lists are searchable and paginated", async ({ page }) => {
  await page.goto("/foresight");
  await expect(page.getByRole("navigation", { name: "Pages" })).toBeVisible();
  const rows = page.locator("tbody tr");
  expect(await rows.count()).toBeLessThanOrEqual(40);
  await page.getByRole("searchbox", { name: "Search" }).fill("Riverbend");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/q=Riverbend/);
  for (const text of await rows.allInnerTexts()) expect(text).toContain("Riverbend");

  await page.goto("/source?show=all&tier=1");
  for (const card of await page.getByRole("article").allInnerTexts())
    expect(card).toContain("Tier 1");
});
