import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`keyboard navigation and forecast data at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "Explore the demo" }).first().click();
    await expect(page).toHaveURL(/\/pulse$/);
    if (width < 768) {
      const menu = page.getByRole("button", { name: "Menu", exact: true });
      await menu.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Navigation" });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(
        true,
      );
      await page.keyboard.press("Escape");
      await expect(menu).toBeFocused();
    } else {
      const link = page.getByRole("navigation", { name: "Primary" }).getByRole("link").first();
      await link.focus();
      await page.keyboard.press("Tab");
      const outline = await page
        .locator(":focus")
        .evaluate((element) => getComputedStyle(element).outlineColor);
      expect(outline).toBe("rgb(134, 237, 197)");
    }
    await page.goto("/foresight/AAR-CHC1/OXY");
    const summary = page.getByText("View consumption as table", { exact: true });
    await summary.focus();
    await page.keyboard.press("Enter");
    const history = page.getByRole("region", { name: "Daily consumption data" });
    await expect(history).toBeVisible();
    await expect(history.getByRole("rowheader")).toHaveCount(60);
    await expect(
      history.getByRole("cell", { name: "Observed", exact: true }).first(),
    ).toBeVisible();
    await history.focus();
    await page.keyboard.press("End");
    await expect.poll(() => history.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      result.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
    ).toEqual([]);
  });
}

test("reduced-motion visitors receive static landing artwork", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const moving = page.locator(".lm-moving");
  expect(await moving.count()).toBeGreaterThan(0);
  for (const element of await moving.all()) await expect(element).toBeHidden();
  const animations = await page
    .locator(".lm-pulse, .lm-rise, .lm-reveal")
    .evaluateAll((elements) => elements.map((element) => getComputedStyle(element).animationName));
  expect(animations.every((name) => name === "none")).toBe(true);
});
