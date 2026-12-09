import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test.describe("Pulse command center", () => {
  test("shows metrics and a prioritized queue computed from records", async ({ page }) => {
    await page.goto("/pulse");
    await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible();
    await expect(page.getByText("Simulated", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Facilities monitored")).toBeVisible();

    const queue = page.getByRole("table", { name: "Predicted shortages ordered by urgency" });
    await expect(queue).toBeVisible();
    // The seeded Riverbend oxytocin surge must be discovered by the forecasting engine.
    await expect(queue.getByRole("row", { name: /Oxytocin injection.*Riverbend/ })).toBeVisible();
  });

  test("raises life-saving alerts independently of facility ratings", async ({ page }) => {
    await page.goto("/pulse");
    const alerts = page.getByRole("region", {
      name: "Life-saving medicines needing immediate attention",
    });
    await expect(alerts).toBeVisible();
    await expect(alerts.getByRole("link").first()).toBeVisible();
    // The full life-saving list (Pulse shows the most urgent first) includes the insulin shortage.
    await page.goto("/foresight?tier=1&risk=at-risk");
    await expect(page.getByRole("link", { name: /Insulin human/ }).first()).toBeVisible();
  });

  test("flags the facility whose inventory report is stale", async ({ page }) => {
    await page.goto("/pulse");
    const row = page.getByRole("row", { name: /Elmstead/ });
    await expect(row.getByText(/Stale/)).toBeVisible();
  });

  test("drills down from the queue to the forecast with evidence and method", async ({ page }) => {
    await page.goto("/pulse");
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Oxytocin injection" }).first().click();
    await expect(page).toHaveURL(/\/foresight\/SIM-.*\/OXY$/);
    await expect(page.getByRole("heading", { name: /Oxytocin injection/, level: 1 })).toBeVisible();
    await expect(page.getByRole("img", { name: /Projected usable inventory/ })).toBeVisible();
    await expect(page.getByRole("img", { name: /Observed daily consumption/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Method and data quality" })).toBeVisible();
    await expect(page.getByText("Forecast, not observed data")).toBeVisible();
  });

  test("says so when there is too little history to forecast", async ({ page }) => {
    await page.goto("/foresight/SIM-PHC1/FEF");
    await expect(page.getByRole("heading", { name: "No forecast available" })).toBeVisible();
  });

  test("returns not found for an unknown pair", async ({ page }) => {
    const response = await page.goto("/foresight/SIM-NOPE/XXX");
    expect(response?.status()).toBe(404);
  });

  test("filters the forecast list", async ({ page }) => {
    await page.goto("/foresight?facility=SIM-CHC3&risk=at-risk");
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toContainText("Lakeside");
    for (const text of await rows.allInnerTexts()) expect(text).toContain("Lakeside");
  });

  for (const path of ["/pulse", "/foresight", "/foresight/SIM-CHC1/OXY"]) {
    test(`has no detectable accessibility violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
