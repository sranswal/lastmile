import { expect, test, type Page } from "@playwright/test";
import { createPool } from "../../src/server/db/pool";
import { testDatabaseUrl } from "../integration/test-db";

/*
 * Guest exploration security: a guest sees only the in-memory simulated network, cannot reach
 * member pages, exports, or operational records, and leaves no trace in the database.
 */

async function counts() {
  const pool = createPool(testDatabaseUrl(), 1);
  try {
    const { rows } = await pool.query<{ t: string; n: number }>(
      `SELECT 'audit' AS t, count(*)::int AS n FROM audit_event
       UNION ALL SELECT 'runs', count(*)::int FROM simulation_run
       UNION ALL SELECT 'transfers', count(*)::int FROM transfer_order
       UNION ALL SELECT 'movements', count(*)::int FROM inventory_movement
       UNION ALL SELECT 'users', count(*)::int FROM app_user`,
    );
    return Object.fromEntries(rows.map((r) => [r.t, r.n]));
  } finally {
    await pool.end();
  }
}

async function startGuest(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore the demo" }).first().click();
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
}

test.beforeAll(async () => {
  // Records that must never be visible to a guest: one operational, one in the shared
  // exploration database (guests read an in-memory network, not the database).
  const pool = createPool(testDatabaseUrl(), 1);
  try {
    await pool.query(
      `INSERT INTO facility (code, name, type, workspace) VALUES
         ('ISO-OPS', 'Isolation Check Operational Hospital', 'district_hospital', 'operational'),
         ('ISO-EXP', 'Isolation Check Exploration Clinic', 'primary_health_centre', 'exploration')
       ON CONFLICT DO NOTHING`,
    );
  } finally {
    await pool.end();
  }
});

test.afterAll(async () => {
  const pool = createPool(testDatabaseUrl(), 1);
  try {
    await pool.query("DELETE FROM facility WHERE code IN ('ISO-OPS', 'ISO-EXP')");
  } finally {
    await pool.end();
  }
});

test("a guest explores the simulated network without changing anything", async ({ page }) => {
  const before = await counts();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await startGuest(page);
  await expect(
    page.getByText(/Read-only demo of a synthetic network, described as of its reference date/),
  ).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Predicted shortages ordered by urgency" }),
  ).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link", { name: /Lifeline/ })).toBeVisible();
  await expect(nav.getByRole("link", { name: /Admin/ })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: /Members/ })).toHaveCount(0);

  await page.goto("/foresight/AAR-CHC1/OXY");
  await expect(page.getByRole("img", { name: /Projected usable inventory/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Batches on hand" })).toBeVisible();

  await page.goto("/lifeline?q=Riverbend");
  await expect(
    page.getByRole("region", { name: /Oxytocin injection.*for Riverbend/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit for approval" })).toHaveCount(0);

  await page.goto("/network");
  await expect(page.getByText("Isolation Check Operational Hospital")).toHaveCount(0);
  await expect(page.getByText("Isolation Check Exploration Clinic")).toHaveCount(0);

  await page.goto("/sandbox");
  await page
    .locator("form", { hasText: "Obstetric demand surge" })
    .getByRole("button", { name: "Run" })
    .click();
  await expect(page.getByText("Preview (not saved)")).toBeVisible({ timeout: 60_000 });

  await page.goto("/ask");
  await page.getByLabel("Your question").fill("Why is oxytocin expected to run out at Riverbend?");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("article", { name: "Answer" })).toContainText(
    /built-in summary|deterministic|Riverbend/i,
  );

  expect(errors).toEqual([]);
  expect(await counts()).toEqual(before);
});

test("a guest cannot reach member pages, exports, or operational records", async ({ page }) => {
  await startGuest(page);
  for (const path of ["/admin", "/admin/policy", "/members", "/data", "/admin/inventory"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in\?guest=members-only/);
  }
  for (const path of ["/api/export/inventory.csv", "/api/import-template/facilities.csv"]) {
    const r = await page.request.get(path);
    expect(r.status()).toBe(403);
  }
  // There is no workspace switcher and no way to select the operational workspace.
  await page.goto("/pulse");
  await expect(page.getByLabel("Workspace")).toHaveCount(0);
  await page
    .context()
    .addCookies([{ name: "lm_workspace", value: "operational", url: page.url() }]);
  await page.goto("/network");
  await expect(page.getByText("Isolation Check Operational Hospital")).toHaveCount(0);
});

test("a forged guest cookie is ignored", async ({ page, context }) => {
  await context.addCookies([
    { name: "lm_guest", value: "AAAAAAAAAAAAAAAA.9999999999999.forged", url: "http://localhost" },
  ]);
  await page.goto("/pulse");
  await expect(page).toHaveURL(/\/sign-in$/);
});
