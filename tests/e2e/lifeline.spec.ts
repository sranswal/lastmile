import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

const plan = (page: import("@playwright/test").Page, medicine: RegExp, facility: RegExp) =>
  page.getByRole("region", { name: new RegExp(`${medicine.source}.*for ${facility.source}`) });

test.describe("Lifeline redistribution", () => {
  test("recommends a feasible, validated transfer for the Riverbend oxytocin shortage", async ({
    page,
  }) => {
    await page.goto("/lifeline?q=Riverbend");
    await expect(page.getByRole("heading", { name: "Lifeline", level: 1 })).toBeVisible();
    const p = plan(page, /Oxytocin injection/, /Riverbend/);
    await expect(p).toBeVisible();
    await p.getByText(/^Review and act on the proposed transfers/).click();
    await expect(p.getByText(/Prevents stockout|Delays stockout/).first()).toBeVisible();
    await expect(p.getByText(/Proposed, not yet approved/).first()).toBeVisible();
    // The evidence behind each transfer is one click away.
    await p
      .getByText(/^Evidence:/)
      .first()
      .click();
    await expect(p.getByRole("table", { name: undefined }).first()).toBeVisible();
    await expect(p.getByRole("row", { name: /Pessimistic stockout/ }).first()).toBeVisible();
    await expect(p.getByText("Batches (earliest expiry first)").first()).toBeVisible();
  });

  test("explains constraint checks and rejected donors", async ({ page }) => {
    await page.goto("/lifeline?q=Lakeside");
    const p = plan(page, /Oxytocin injection/, /Lakeside/);
    await p.getByText(/^Review and act on the proposed transfers/).click();
    await p
      .getByText(/^Evidence:/)
      .first()
      .click();
    await expect(
      p.getByText("Donor keeps its safety stock under pessimistic demand").first(),
    ).toBeVisible();
    await p.getByText(/Donors considered/).click();
    await expect(p.getByText("Would breach donor safety stock").first()).toBeVisible();
  });

  test("states that a late insulin transfer cannot prevent the stockout", async ({ page }) => {
    await page.goto("/lifeline?q=Lakeside");
    const p = plan(page, /Insulin human/, /Lakeside/);
    await p.getByText(/^Review and act on the proposed transfers/).click();
    await expect(p.getByText("Reduces shortfall, arrives late").first()).toBeVisible();
    await expect(p.getByText("Normal window missed").first()).toBeVisible();
    await expect(p.getByRole("note")).toContainText(/cannot prevent it|arrive too late|too late/i);
  });

  test("shows that a different amoxicillin formulation is not a match", async ({ page }) => {
    await page.goto("/lifeline?q=Hillcrest");
    const p = plan(page, /Amoxicillin capsule/, /Hillcrest/);
    await p.getByText(/Donors considered/).click();
    await expect(p.getByText("Incompatible formulation").first()).toBeVisible();
  });

  test("routes around a closed road", async ({ page }) => {
    await page.goto("/lifeline?q=Cedar");
    const p = plan(page, /Oral rehydration salts/, /Cedar Flats/);
    await p.getByText(/Donors considered/).click();
    await expect(p.getByText("Route closed").first()).toBeVisible();
    await p.getByText(/^Review and act on the proposed transfers/).click();
    await expect(p.getByText("Prevents stockout").first()).toBeVisible();
  });

  test("appears on the forecast detail and on Pulse", async ({ page }) => {
    await page.goto("/foresight/SIM-CHC1/OXY");
    await expect(page.getByRole("heading", { name: "Recommended action" })).toBeVisible();
    await page.goto("/pulse");
    await expect(page.getByText("Preventable by transfer")).toBeVisible();
    await expect(page.getByText("Need procurement or emergency supply")).toBeVisible();
  });
  test("shows a consolidated, step-by-step plan for the Riverbend oxytocin shortage", async ({
    page,
  }) => {
    await page.goto("/lifeline?q=Riverbend");
    const p = plan(page, /Oxytocin injection/, /Riverbend/);
    const summary = p.getByRole("region", { name: "Intervention plan" });
    await expect(summary).toBeVisible();
    await expect(summary.getByText(/Conditional on approval|reduce/i).first()).toBeVisible();
    await expect(
      summary.getByRole("table", { name: "Proposed steps in planning order" }),
    ).toBeVisible();
    await p.getByText(/^Review and act on the proposed transfers/).click();
    await expect(p.getByText(/^Step 1:/).first()).toBeVisible();
  });
  test("filters recommendations by search and criticality", async ({ page }) => {
    await page.goto("/lifeline?q=Riverbend&tier=1");
    const regions = page.getByRole("region", { name: /for Riverbend/ });
    await expect(regions.first()).toBeVisible();
    for (const name of await regions.evaluateAll((els) =>
      els.map((e) => e.getAttribute("aria-labelledby")),
    ))
      expect(name).toContain("SIM-CHC1");
    await page.goto("/lifeline?q=no-such-medicine");
    await expect(page.getByText("No shortages match these filters.")).toBeVisible();
  });

  test("has no detectable accessibility violations", async ({ page }) => {
    await page.goto("/lifeline");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
  });
});
