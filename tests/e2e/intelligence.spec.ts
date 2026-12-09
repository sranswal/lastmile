import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page, "admin@lastmile.demo");
});

async function noAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 100)}`)).toEqual([]);
}

test("Rescue finds expiring atorvastatin and a facility that can use it in time", async ({
  page,
}) => {
  await page.goto("/rescue");
  const section = page.getByRole("region", { name: /Atorvastatin tablet.*Westmere/ });
  await expect(section).toBeVisible();
  await expect(section.getByText(/projected to expire unused/)).toBeVisible();
  await expect(section.getByText("Rescues expiring stock").first()).toBeVisible();
  await expect(page.getByText("Expired on hand")).toBeVisible();
  await expect(page.getByText(/Expiring unused, next 28 d/)).toBeVisible();
  await expect(page.getByText(/Expiring unused, next 120 d/)).toBeVisible();
  await noAxeViolations(page);
});

test("Ask Lastmile answers from verified data with a labelled deterministic summary when Gemini is not configured", async ({
  page,
}) => {
  await page.goto("/ask");
  await page.getByLabel("Your question").fill("Why is oxytocin expected to run out at Riverbend?");
  await page.getByRole("button", { name: "Ask" }).click();
  const answer = page.getByRole("article", { name: "Answer" });
  await expect(answer).toContainText(/Oxytocin injection at Riverbend/);
  await expect(answer).toContainText(/simulated data/);
  await expect(answer.getByRole("link", { name: /Oxytocin injection at Riverbend/ })).toBeVisible();
  await noAxeViolations(page);
});

test("Facility page shows the security score with coverage and contributing factors", async ({
  page,
}) => {
  await page.goto("/facilities/SIM-CHC3");
  await expect(page.getByRole("heading", { name: "Medicine Security Score" })).toBeVisible();
  await expect(page.getByText(/Assessment coverage \d+%/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Critical intervention alerts" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Forecast stock coverage" })).toBeVisible();
  await noAxeViolations(page);
});

test("Network map renders facilities, routes, and filters with an accessible list", async ({
  page,
}) => {
  await page.goto("/network?medicine=OXY");
  await expect(page.getByRole("group", { name: "Schematic of the supply network" })).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Facilities shown on the map" }).getByRole("row"),
  ).toHaveCount(13);
  await expect(page.getByText(/Positions are schematic/)).toBeVisible();
  await noAxeViolations(page);
});

test("Briefing lists prioritized items linked to their actions and records a review baseline", async ({
  page,
}) => {
  await page.goto("/briefing");
  await expect(page.getByText("Critical alert").first()).toBeVisible();
  await page.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(
    page.getByText(/Changes are compared with the review by admin@lastmile.demo/),
  ).toBeVisible();
  await noAxeViolations(page);
});

test("Sandbox runs a scenario through the real engines and reproduces it exactly", async ({
  page,
}) => {
  await page.goto("/sandbox");
  const form = page.locator("form", { hasText: "Obstetric demand surge" });
  await form.getByLabel("Demand paths").fill("10");
  await form.getByRole("button", { name: "Run" }).click();
  await expect(page.getByRole("heading", { name: "Obstetric demand surge", level: 1 })).toBeVisible(
    { timeout: 30_000 },
  );
  const table = page.getByRole("table", { name: "Outcomes by strategy, mean over demand paths" });
  await expect(table.getByRole("columnheader", { name: "No intervention" })).toBeVisible();
  const first = await table.innerText();
  await page.getByRole("button", { name: "Run again with the same inputs" }).click();
  await expect(page).toHaveURL(/\/sandbox\/runs\//);
  await expect(page.getByRole("heading", { name: "Obstetric demand surge", level: 1 })).toBeVisible(
    { timeout: 30_000 },
  );
  expect(
    await page
      .getByRole("table", { name: "Outcomes by strategy, mean over demand paths" })
      .innerText(),
  ).toBe(first);
  await noAxeViolations(page);
});
