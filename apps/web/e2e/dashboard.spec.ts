import { expect, test } from "@playwright/test";

const WAKE_MS = 150_000;
const LOCAL = !process.env.E2E_BASE_URL;

test("a visitor explores the dashboard: overview, issues, filters and an issue", async ({
  page,
}) => {
  await page.goto("/demo/overview");
  const start = page.getByRole("button", { name: "Start the demo" });
  const heading = page.getByRole("heading", { name: "Overview", level: 1 });
  await expect(start.or(heading)).toBeVisible({ timeout: WAKE_MS });
  if (await start.isVisible()) await start.click();

  const tip = page.getByRole("complementary", { name: "Tip" });
  await expect(tip).toContainText("breaks on purpose");
  await tip.getByRole("button", { name: "Got it" }).click();
  await expect(tip).toBeHidden();

  await expect(page.getByText("Open issues", { exact: true })).toBeVisible();
  await expect(page.getByRole("figure", { name: "Events per day" })).toBeVisible();
  const noisy = page.getByRole("region", { name: "Noisiest open issues" });
  await noisy.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/demo\/issues\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("figure", { name: /^Events, last/ })).toBeVisible();

  await page.getByRole("link", { name: "Issues", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/issues$/);
  await expect(page.getByText(/issues? shown/)).toBeVisible();

  await page.getByLabel("Search").fill("coupon");
  await expect(page).toHaveURL(/q=coupon/);
  const coupon = page.getByRole("link", { name: /reading 'percent'/ });
  await expect(coupon).toBeVisible();

  await page.getByLabel("Status").selectOption("all");
  await expect(page).toHaveURL(/status=all/);
  await page.reload();
  await expect(page.getByLabel("Search")).toHaveValue("coupon");
  await expect(page.getByLabel("Status")).toHaveValue("all");

  await coupon.click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("reading 'percent'");

  const ignore = page.getByRole("button", { name: "Ignore" });
  if (await ignore.isVisible()) {
    await ignore.click();
    await expect(page.getByText(/^Ignored\./)).toBeVisible();
    await page.getByRole("button", { name: "Stop ignoring" }).click();
    await expect(ignore).toBeVisible();
  }

  if (LOCAL) {
    const note = `E2E check ${Date.now()}`;
    await page.getByLabel("Add a note").fill(note);
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText(note)).toBeVisible();
  }

  await page.goBack();
  await expect(page).toHaveURL(/q=coupon/);
});

test("a stale link to a missing issue explains itself", async ({ page }) => {
  await page.goto("/demo/issues/00000000-0000-4000-8000-000000000000");
  const start = page.getByRole("button", { name: "Start the demo" });
  const missing = page.getByRole("heading", { name: "Issue not found" });
  await expect(start.or(missing)).toBeVisible({ timeout: WAKE_MS });
  if (await start.isVisible()) await start.click();
  await expect(missing).toBeVisible();
  await page.getByRole("link", { name: "See all issues" }).click();
  await expect(page).toHaveURL(/\/demo\/issues$/);
});
