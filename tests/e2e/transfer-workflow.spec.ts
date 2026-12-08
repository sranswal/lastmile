import { expect, test, type Page } from "@playwright/test";
import { signIn, signOut } from "./helpers";

/*
 * The full shortage-prevention journey across four roles, run in order against one transfer:
 * submit (recipient operator) -> approve and reserve (donor approver) -> dispatch (donor operator)
 * -> partial and final receipt (recipient operator) -> reconcile (recipient administrator).
 */
test.describe.configure({ mode: "serial" });

let transferUrl = "";
// The recommended donor depends on the plan; the demo accounts cover the district hospital and hub.
let donorStaff = "dh";

const latest = (page: Page) => page.getByRole("status").filter({ hasText: "Latest update" });

test("recipient operator submits the recommended transfer for approval", async ({ page }) => {
  await signIn(page, "riverbend.operator@lastmile.demo");
  await page.goto("/lifeline?q=Riverbend");
  const plan = page.getByRole("region", { name: /Oxytocin injection.*for Riverbend/ });
  await plan.getByText(/^Review and act on the proposed transfers/).click();
  const card = plan
    .getByRole("article", {
      name: /from Northfield District (Hospital|Medicine Hub) to Riverbend/,
    })
    .first();
  donorStaff = /Medicine Hub/.test((await card.getAttribute("aria-label")) ?? "") ? "hub" : "dh";
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Submit for approval" }).click();
  // Once submitted, the recommendation shows the transfer it became instead of the submit button.
  const link = card.getByRole("link", { name: /Transfer \d+/ });
  await expect(link).toBeVisible();
  transferUrl = (await link.getAttribute("href"))!;
  await page.goto(transferUrl);
  await expect(latest(page)).toContainText("Submitted for approval");
  await expect(page.getByRole("button", { name: "Approve and reserve stock" })).toHaveCount(0);
  await signOut(page);
});

test("donor approver approves after revalidation, reserving the stock", async ({ page }) => {
  await signIn(page, `${donorStaff}.approver@lastmile.demo`);
  await page.goto(transferUrl);
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Approve and reserve stock" }).click();
  await expect(latest(page)).toContainText("Stock reserved at donor");
  await expect(page.getByText("Approved, stock reserved").first()).toBeVisible();
  await signOut(page);
});

test("the approved transfer counts as incoming supply for the recipient", async ({ page }) => {
  await signIn(page, "riverbend.operator@lastmile.demo");
  await page.goto("/foresight/SIM-CHC1/OXY");
  const supply = page.getByRole("region", { name: "Incoming supply" });
  await expect(supply.getByRole("link", { name: /Transfer \d+/ })).toBeVisible();
  await signOut(page);
});

test("donor operator dispatches the shipment", async ({ page }) => {
  await signIn(page, `${donorStaff}.operator@lastmile.demo`);
  await page.goto(transferUrl);
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Record dispatch" }).click();
  await expect(latest(page)).toContainText("Dispatched");
  await signOut(page);
});

test("recipient records a partial receipt, then the rest", async ({ page }) => {
  await signIn(page, "riverbend.operator@lastmile.demo");
  await page.goto(transferUrl);
  const received = page.getByLabel("Received").first();
  // The recommended quantity depends on shared seeded state, so receive roughly half of it.
  const total = Number(await received.inputValue());
  expect(total).toBeGreaterThanOrEqual(2);
  const partial = Math.floor(total / 2);
  await received.fill(String(partial));
  await page.getByRole("button", { name: "Record receipt" }).click();
  await expect(latest(page)).toContainText("Partly received");
  await expect(page.getByText("In transit (partly received)").first()).toBeVisible();
  await expect(page.getByLabel("Received").first()).toHaveValue(String(total - partial));
  await page.getByRole("button", { name: "Record receipt" }).click();
  await expect(latest(page)).toContainText("Delivered");
  await signOut(page);
});

test("recipient administrator reconciles with balanced ledgers and a full audit trail", async ({
  page,
}) => {
  await signIn(page, "riverbend.admin@lastmile.demo");
  await page.goto(transferUrl);
  await page.getByRole("button", { name: "Reconcile transfer" }).click();
  await expect(latest(page)).toContainText("Reconciled");
  const trail = page.getByRole("region", { name: "Audit trail" });
  for (const step of [
    "Submitted for approval",
    "Approved",
    "Stock reserved at donor",
    "Dispatched",
    "Partly received",
    "Delivered",
    "Reconciled",
  ]) {
    await expect(trail.getByText(step, { exact: true })).toBeVisible();
  }
});
