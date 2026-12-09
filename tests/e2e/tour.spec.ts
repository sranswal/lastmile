import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/* Journey A: an anonymous visitor explores, follows the guided tour, and gets an explanation. */
test("a guest follows the guided tour from detection to explanation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore the demo" }).first().click();
  await expect(page.getByRole("heading", { name: "Pulse", level: 1 })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("link", { name: "Take the guided tour" }).first().click();
  await expect(page.getByRole("heading", { name: "Guided tour", level: 1 })).toBeVisible();
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  await page.getByRole("button", { name: "Start the guided tour" }).click();
  const bar = page.getByRole("region", { name: "Guided tour" });
  const expected = [
    "Pulse",
    "Foresight",
    "Lifeline",
    "Rescue",
    "Source",
    "Sandbox",
    "Ask Lastmile",
  ];
  for (let i = 0; i < expected.length; i++) {
    await expect(bar).toContainText(`step ${i + 1} of ${expected.length}: ${expected[i]}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 60_000 });
    if (i < expected.length - 1) await bar.getByRole("button", { name: "Next" }).click();
  }
  // The Sandbox step opened a precomputed result, and the last step prefilled a question.
  await expect(page.getByLabel("Your question")).not.toHaveValue("");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText("Deterministic summary").first()).toBeVisible({ timeout: 30_000 });
  await bar.getByRole("button", { name: "Previous" }).click();
  await expect(page.getByText("Precomputed simulation, not a live run")).toBeVisible({
    timeout: 30_000,
  });
  await bar.getByRole("button", { name: "Exit tour" }).click();
  await expect(bar).toHaveCount(0);
});
