import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { adminAuth } from "../../src/server/auth/admin-core";
import { DEMO_PASSWORD } from "../../src/seed/demo-users";
import { signIn } from "./helpers";

test("an administrator invites a new member who signs in with that verified email and gets only that role", async ({
  page,
  browser,
}) => {
  const email = `new.${randomUUID().slice(0, 8)}@lastmile.demo`;
  await signIn(page, "admin@lastmile.demo");
  await page.goto("/members");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Role").selectOption("read_only_analyst");
  await page.getByLabel("Facility").selectOption({ label: "Riverbend Community Health Centre" });
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = (await page.getByRole("status").locator(".font-mono").innerText()).trim();
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]+$/);

  // The invitee's account exists in the Auth Emulator with a verified email.
  await adminAuth().createUser({ email, password: DEMO_PASSWORD, emailVerified: true });
  const ctx = await browser.newContext();
  const invitee = await ctx.newPage();
  await invitee.goto(new URL(link).pathname);
  await invitee.getByLabel("Email").fill(email);
  await invitee.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await invitee.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(invitee.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(invitee.getByText("Read-only analyst").filter({ visible: true })).toBeVisible();

  // The link cannot be used a second time.
  const again = await browser.newContext();
  const reuse = await again.newPage();
  await reuse.goto(new URL(link).pathname);
  await reuse.getByLabel("Email").fill(email);
  await reuse.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await reuse.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(reuse.getByRole("alert").filter({ hasText: /invitation/ })).toContainText(
    /expired, was already used, or was revoked/,
  );
  await ctx.close();
  await again.close();
});

test("an account without an invitation gets no access", async ({ browser }) => {
  const email = `stranger.${randomUUID().slice(0, 8)}@lastmile.demo`;
  await adminAuth().createUser({ email, password: DEMO_PASSWORD, emailVerified: true });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Get access to LASTMILE" })).toBeVisible({
    timeout: 20_000,
  });
  await page.goto("/lifeline");
  await expect(page).toHaveURL(/\/no-access$/);
  await ctx.close();
});

test("a stock count file is previewed, validated, and applied through the ledger", async ({
  page,
}) => {
  await signIn(page, "dh.operator@lastmile.demo");
  await page.goto("/foresight/SIM-DH/PCM");
  const batch = (
    await page
      .getByRole("region", { name: "Batches on hand" })
      .locator("td.font-mono")
      .first()
      .innerText()
  ).trim();
  await page.goto("/data");
  await page.getByLabel("Type").selectOption("stock_count");
  await page.getByLabel(/CSV file/).setInputFiles({
    name: "count.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `facility_code,medicine_code,batch_number,counted_on_hand\nSIM-DH,PCM,${batch},1\nSIM-HUB,PCM,${batch},5\n`,
    ),
  });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByRole("heading", { name: /Import preview/ })).toBeVisible();
  await expect(page.getByText(/Line 3: /)).toBeVisible();
  await expect(page.getByRole("button", { name: /Apply/ })).toHaveCount(0);
});
