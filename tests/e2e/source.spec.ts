import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn, signOut } from "./helpers";

test.describe.configure({ mode: "serial" });

let orderUrl = "";

test("lists urgent procurement, including an emergency for Lakeside insulin", async ({ page }) => {
  await signIn(page, "procurement@lastmile.demo");
  await page.goto("/source");
  await expect(page.getByRole("heading", { name: "Source", level: 1 })).toBeVisible();
  const insulin = page.getByRole("article", { name: /Insulin human.*Lakeside/ });
  await expect(insulin.getByText("Emergency supply needed")).toBeVisible();
  await expect(insulin.getByText(/arrives in about .* after the projected stockout/)).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test("an officer requests an order; it is not yet counted as supply", async ({ page }) => {
  await signIn(page, "procurement@lastmile.demo");
  await page.goto("/source");
  const card = page.getByRole("article", { name: /Oxytocin injection.*Riverbend/ });
  await card.getByRole("button", { name: "Request purchase order" }).click();
  const row = page.getByRole("row", { name: /PO-SIM-CHC1/ });
  await expect(row.getByText("Requested, awaiting confirmation")).toBeVisible();
  orderUrl = (await row.getByRole("link").getAttribute("href"))!;
  await page.goto(orderUrl);
  await expect(
    page.getByText("You requested this order, so another procurement user must confirm it."),
  ).toBeVisible();
  await signOut(page);
});

test("a second officer confirms it, and the order becomes incoming supply", async ({ page }) => {
  await signIn(page, "procurement.lead@lastmile.demo");
  await page.goto(orderUrl);
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.getByText("Confirmed with supplier").first()).toBeVisible();
  await expect(page.getByText(/Yes, \d+ units/)).toBeVisible();
});
