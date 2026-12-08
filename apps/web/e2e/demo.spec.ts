import { expect, test } from "@playwright/test";
import { DEMO_STATE } from "./paths";

const WAKE_MS = 150_000;
const WORKER_MS = 20_000;

test("a visitor tries the demo from the home page to an issue and back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Try the demo" }).first().click();
  await expect(page).toHaveURL(/\/demo$/);

  const start = page.getByRole("button", { name: "Start the demo" });
  const end = page.getByRole("button", { name: "End demo" });
  await expect(start.or(end)).toBeVisible({ timeout: WAKE_MS });
  if (await start.isVisible()) await start.click();
  await expect(page.getByText(/shares one sample shop/i)).toBeVisible();
  await expect(page.getByText(/of 10 runs left/)).toBeVisible();

  const card = page.getByRole("article", { name: "Include a fake password" });
  await card.getByRole("button", { name: /^Run/ }).click();
  await expect(card.getByText("Look for:")).toBeVisible({ timeout: 30_000 });

  const issues = page.getByRole("region", { name: "Issues in the sample shop" });
  const loginLink = page.getByRole("link", { name: /^LoginError/ });
  const loginIssue = issues.getByRole("link", { name: /^LoginError/ });
  const loginRow = issues.getByRole("listitem").filter({ has: loginLink });
  await expect(loginRow.getByText(/^(new|\+\d+)$/)).toBeVisible({ timeout: WORKER_MS });

  await loginIssue.click();
  await expect(page).toHaveURL(/\/demo\/issues\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("[REDACTED]");
  await expect(page.getByText("crashed here")).toBeVisible();
  const body = page.locator("body");
  await expect(body).not.toContainText("hunter2-demo");
  await expect(body).not.toContainText("visitor@sample-shop.test");

  await expect(page.getByRole("figure", { name: "Events, last 14 days" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^(Resolve|Reopen|Stop ignoring)$/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Break the shop" }).click();
  await end.click();
  await expect(start).toBeVisible();

  await start.click();
  await expect(end).toBeVisible();
  await page.context().storageState({ path: DEMO_STATE });
});
