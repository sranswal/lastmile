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
    await page.goto("/lifeline");
    await expect(page.getByRole("heading", { name: "Lifeline", level: 1 })).toBeVisible();
    const p = plan(page, /Oxytocin injection/, /Riverbend/);
    await expect(p).toBeVisible();
    await expect(p.getByText("Prevents stockout").first()).toBeVisible();
    await expect(p.getByText(/Proposed, not yet approved/).first()).toBeVisible();
    await expect(p.getByRole("table", { name: undefined }).first()).toBeVisible();
    await expect(p.getByRole("row", { name: /Pessimistic stockout/ }).first()).toBeVisible();
    await expect(p.getByText("Batches (earliest expiry first)").first()).toBeVisible();
  });

  test("explains constraint checks and rejected donors", async ({ page }) => {
    await page.goto("/lifeline");
    const p = plan(page, /Oxytocin injection/, /Lakeside/);
    await p
      .getByText(/Constraint checks/)
      .first()
      .click();
    await expect(
      p.getByText("Donor keeps its safety stock under pessimistic demand").first(),
    ).toBeVisible();
    await p.getByText(/Donors considered/).click();
    await expect(p.getByText("Would breach donor safety stock").first()).toBeVisible();
  });

  test("states that a late insulin transfer cannot prevent the stockout", async ({ page }) => {
    await page.goto("/lifeline");
    const p = plan(page, /Insulin human/, /Lakeside/);
    await expect(p.getByText("Reduces shortfall, arrives late").first()).toBeVisible();
    await expect(p.getByText("Normal window missed").first()).toBeVisible();
    await expect(p.getByRole("note")).toContainText(/cannot prevent it|arrive too late|too late/i);
  });

  test("shows that a different amoxicillin formulation is not a match", async ({ page }) => {
    await page.goto("/lifeline");
    const p = plan(page, /Amoxicillin capsule/, /Hillcrest/);
    await p.getByText(/Donors considered/).click();
    await expect(p.getByText("Incompatible formulation").first()).toBeVisible();
  });

  test("routes around a closed road", async ({ page }) => {
    await page.goto("/lifeline");
    const p = plan(page, /Oral rehydration salts/, /Cedar Flats/);
    await p.getByText(/Donors considered/).click();
    await expect(p.getByText("Route closed").first()).toBeVisible();
    await expect(p.getByText("Prevents stockout").first()).toBeVisible();
  });

  test("appears on the forecast detail and on Pulse", async ({ page }) => {
    await page.goto("/foresight/SIM-CHC1/OXY");
    await expect(page.getByRole("heading", { name: "Recommended action" })).toBeVisible();
    await page.goto("/");
    await expect(page.getByText("Transfers proposed")).toBeVisible();
    await expect(page.getByText("Still exposed after transfers")).toBeVisible();
  });

  test("has no detectable accessibility violations", async ({ page }) => {
    await page.goto("/lifeline");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
  });
});
