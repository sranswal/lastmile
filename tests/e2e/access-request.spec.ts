import { expect, test, type Page } from "@playwright/test";
import { signIn, signOut } from "./helpers";

/*
 * Self-service access through the Auth Emulator: create an account, verify the email, request
 * access, and have a network administrator approve it with an explicit role and facility.
 */
test.describe.configure({ mode: "serial" });

const EMULATOR = "http://127.0.0.1:9099";
const email = `requester-${Date.now()}@example.test`;
const password = "lastmile-request-1";

async function passwordSignIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("a new account must verify its email before any session is created", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Your name").fill("Asha Verma");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Verify your email address" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Resend available in/ })).toBeDisabled();

  // Signing in again without verifying still creates no session.
  await page.getByRole("button", { name: "I have verified it: sign in again" }).click();
  await passwordSignIn(page);
  await expect(page.getByRole("heading", { name: "Verify your email address" })).toBeVisible();
  expect((await page.context().cookies()).some((c) => c.name === "__session")).toBe(false);
});

test("a verified account without membership can request access", async ({ page, request }) => {
  const codes = await (
    await request.get(`${EMULATOR}/emulator/v1/projects/demo-lastmile/oobCodes`)
  ).json();
  const verify = (codes.oobCodes as { email: string; requestType: string; oobLink: string }[])
    .filter((c) => c.email === email && c.requestType === "VERIFY_EMAIL")
    .at(-1)!;
  // The emulator's action link applies the verification when fetched.
  await request.get(verify.oobLink);

  await passwordSignIn(page);
  await expect(page.getByRole("heading", { name: "Get access to LASTMILE" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(`Requesting as ${email}`)).toBeVisible();
  await page.getByLabel("Workspace").selectOption("exploration");
  await page.getByLabel("Organization").fill("Aaranya District Health Office");
  await page.getByLabel("What you need to do").selectOption("inventory_operator");
  await page.getByLabel("Reason").fill("I record medicine receipts for the district store.");
  await page.getByRole("button", { name: "Request access" }).click();
  await expect(page.getByText("Your request was sent.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Request pending" })).toBeVisible();
  // Nothing in the workspace is reachable while the request is pending.
  await page.goto("/lifeline");
  await expect(page).toHaveURL(/\/no-access$/);
  // Switching to the demo ends the account session first; the demo never inherits it.
  await page.getByRole("button", { name: "Sign out and explore the demo" }).click();
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/Read-only demo of a synthetic network/)).toBeVisible();
  expect((await page.context().cookies()).some((c) => c.name === "__session")).toBe(false);
});

test("an administrator approves with an explicit role and facility", async ({ page }) => {
  await signIn(page, "admin@lastmile.demo");
  await page.goto("/members");
  const item = page.getByRole("listitem").filter({ hasText: email }).first();
  await expect(item).toBeVisible();
  await item.getByLabel("Grant as", { exact: true }).selectOption("read_only_analyst");
  await item.getByLabel("Scoped to", { exact: true }).selectOption({ index: 1 });
  await item.getByRole("button", { name: "Approve" }).click();
  // The decided request leaves the queue; the person then reaches the workspace below.
  await expect(page.getByRole("heading", { name: /Access requests \(0 pending\)/ })).toBeVisible();
  await signOut(page);

  await passwordSignIn(page);
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
});

test("disabling the account ends access on the next request, with the session still open", async ({
  page,
  browser,
}) => {
  await passwordSignIn(page);
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 20_000,
  });

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, "admin@lastmile.demo");
  await admin.goto("/members");
  admin.on("dialog", (d) => void d.accept());
  await admin
    .getByRole("row")
    .filter({ hasText: email })
    .getByRole("button", { name: "Disable account" })
    .click();
  await expect(
    admin.getByRole("row").filter({ hasText: email }).getByText("Disabled"),
  ).toBeVisible();
  await adminContext.close();

  // The requester's session cookie is still present, but nothing protected is served any more.
  expect((await page.context().cookies()).some((c) => c.name === "__session")).toBe(true);
  await page.goto("/lifeline");
  await expect(page.getByRole("heading", { name: "Account disabled" })).toBeVisible();
  const exported = await page.request.get("/api/export/inventory.csv");
  expect([401, 403]).toContain(exported.status());
});

test("password reset never reveals whether an account exists", async ({ page }) => {
  for (const address of [email, `nobody-${Date.now()}@example.test`]) {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await page.getByLabel("Email").fill(address);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("If an account exists for this email")).toBeVisible();
  }
});
