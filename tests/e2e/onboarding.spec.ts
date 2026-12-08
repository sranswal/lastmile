import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { todayUtc, addDays } from "../../src/lib/dates";
import { adminAuth } from "../../src/server/auth/admin-core";
import { bootstrapAdministrator } from "../../src/server/auth/users";
import { createPool } from "../../src/server/db/pool";
import { DEMO_PASSWORD } from "../../src/seed/demo-users";
import { testDatabaseUrl } from "../integration/test-db";

/*
 * Acceptance: an administrator turns the empty operational workspace of the isolated test
 * database into a working network using only the product (forms and CSV imports), gets a real
 * forecast and recommendation, and completes an approved transfer with a second person.
 * The only step outside the browser is the documented one-time bootstrap of the first
 * administrator (pnpm admin:bootstrap), done here against the test database and Auth Emulator.
 */

test.describe.configure({ mode: "serial" });

const ADMIN = `ops.admin.${randomUUID().slice(0, 6)}@lastmile.demo`;
const today = todayUtc();
let transferUrl = "";

async function signInAs(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
}

async function importCsv(page: Page, kind: string, csv: string) {
  await page.goto("/data");
  await page.getByLabel("Type").selectOption(kind);
  await page.getByLabel(/CSV file/).setInputFiles({
    name: `${kind}.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByRole("heading", { name: /Import preview/ })).toBeVisible();
  await expect(page.getByText("Ready to apply")).toBeVisible();
  await page.getByRole("button", { name: /^Apply \d+ row/ }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Applied/ })).toBeVisible();
}

test.beforeAll(async () => {
  const user = await adminAuth().createUser({
    email: ADMIN,
    password: DEMO_PASSWORD,
    emailVerified: true,
  });
  const pool = createPool(testDatabaseUrl(), 1);
  try {
    await bootstrapAdministrator(
      pool,
      { uid: user.uid, email: ADMIN, emailVerified: true, name: "Operations admin" },
      "operational",
    );
  } finally {
    await pool.end();
  }
});

test("an empty operational workspace leads the administrator to setup", async ({ page }) => {
  await signInAs(page, ADMIN);
  await expect(page.getByRole("heading", { name: "This network is not set up yet" })).toBeVisible();
  await page.getByRole("link", { name: "Open network setup" }).click();
  await expect(page.getByText("0 of 6 tasks complete")).toBeVisible();
});

test("the network is registered through forms and CSV imports", async ({ page }) => {
  await signInAs(page, ADMIN);

  await page.goto("/admin/facilities");
  const form = page.getByRole("region", { name: "Register a facility" });
  await form.getByLabel("Code").fill("HUB");
  await form.getByLabel("Name").fill("Hub Hospital");
  await form.getByLabel("Type").selectOption("district_hospital");
  await form.getByRole("button", { name: "Register facility" }).click();
  await expect(form.getByRole("status")).toContainText("Facility HUB registered");

  await importCsv(
    page,
    "facilities",
    "code,name,type,timezone,map_x,map_y\nPHC-A,River PHC,primary_health_centre,UTC,20,30\nPHC-B,Hill PHC,primary_health_centre,UTC,80,70\n",
  );
  await importCsv(
    page,
    "medicines",
    "code,name,substance,strength,form,unit,criticality_tier,storage\nAMX,Amoxicillin,amoxicillin,500 mg,capsule,capsule,2,ambient\n",
  );

  await page.goto("/admin/suppliers");
  const sup = page.getByRole("region", { name: "Register a supplier" });
  await sup.getByLabel("Code").fill("CMS");
  await sup.getByLabel("Name").fill("Central Medical Stores");
  await sup.getByRole("button", { name: "Register supplier" }).click();
  await expect(sup.getByRole("status")).toContainText("Supplier CMS registered");

  await importCsv(
    page,
    "supplier_items",
    "supplier_code,medicine_code,lead_time_days,unit_cost\nCMS,AMX,21,0.04\n",
  );
  await importCsv(
    page,
    "routes",
    "from_facility_code,to_facility_code,travel_hours,transport_cost,cold_chain,available,both_directions,note\nHUB,PHC-A,3,40,no,yes,yes,\nHUB,PHC-B,5,,no,yes,yes,\n",
  );
  const expiry = addDays(today, 400);
  await importCsv(
    page,
    "opening_stock",
    `facility_code,medicine_code,batch_number,expiry_date,quantity,unit_cost,status\nHUB,AMX,AX1,${expiry},6000,0.04,active\nPHC-A,AMX,AX2,${expiry},60,0.04,active\nPHC-B,AMX,AX3,${expiry},900,,active\n`,
  );
  const history: string[] = [];
  for (let d = 1; d <= 30; d++) {
    history.push(`PHC-A,AMX,${addDays(today, -d)},${18 + (d % 5)},observed`);
    history.push(`HUB,AMX,${addDays(today, -d)},${40 + (d % 7)},observed`);
    history.push(`PHC-B,AMX,${addDays(today, -d)},${10 + (d % 3)},observed`);
  }
  await importCsv(
    page,
    "consumption",
    `facility_code,medicine_code,date,quantity,status\n${history.join("\n")}\n`,
  );

  await page.goto("/admin");
  await expect(page.getByText("6 of 6 tasks complete")).toBeVisible();
});

test("the new network produces a real forecast and recommendation", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signInAs(page, ADMIN);
  const queue = page.getByRole("table", { name: "Predicted shortages ordered by urgency" });
  await expect(queue.getByRole("row", { name: /Amoxicillin.*River PHC/ })).toBeVisible();
  await page.goto("/foresight/PHC-A/AMX");
  await expect(page.getByRole("img", { name: /Projected usable inventory/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recommended action" })).toBeVisible();
  await page.goto("/lifeline?q=River");
  const plan = page.getByRole("region", { name: /Amoxicillin.*for River PHC/ });
  await plan.getByText(/^Review and act on the proposed transfers/).click();
  const card = plan.getByRole("article", { name: /from Hub Hospital to River PHC/ });
  await card.getByRole("button", { name: "Submit for approval" }).click();
  const link = card.getByRole("link", { name: /Transfer \d+/ });
  await expect(link).toBeVisible();
  transferUrl = (await link.getAttribute("href"))!;
  expect(errors).toEqual([]);
});

test("a second person approves, and the transfer is dispatched and received", async ({
  page,
  browser,
}) => {
  await signInAs(page, ADMIN);
  const approverEmail = `ops.approver.${randomUUID().slice(0, 6)}@lastmile.demo`;
  await page.goto("/members");
  await page.getByLabel("Email").fill(approverEmail);
  await page.getByLabel("Role").selectOption("transfer_approver");
  await page.getByLabel("Facility").selectOption({ label: "Hub Hospital" });
  await page.getByRole("button", { name: "Create invitation" }).click();
  const invite = (await page.getByRole("status").locator(".font-mono").innerText()).trim();
  await adminAuth().createUser({
    email: approverEmail,
    password: DEMO_PASSWORD,
    emailVerified: true,
  });

  const ctx = await browser.newContext();
  const approver = await ctx.newPage();
  await approver.goto(new URL(invite).pathname);
  await approver.getByLabel("Email").fill(approverEmail);
  await approver.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await approver.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(approver.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await approver.goto(transferUrl);
  approver.on("dialog", (d) => void d.accept());
  await approver.getByRole("button", { name: "Approve and reserve stock" }).click();
  await expect(approver.getByText("Approved, stock reserved").first()).toBeVisible();
  await ctx.close();

  page.on("dialog", (d) => void d.accept());
  await page.goto(transferUrl);
  await page.getByRole("button", { name: "Record dispatch" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Latest update" })).toContainText(
    "Dispatched",
  );
  await page.getByRole("button", { name: "Record receipt" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Latest update" })).toContainText(
    "Delivered",
  );
  await page.goto("/admin/inventory?facility=PHC-A");
  await expect(page.getByRole("table", { name: /Batches at River PHC/ })).toContainText("AX1");
});
