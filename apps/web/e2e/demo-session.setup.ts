import { expect, test as setup } from "@playwright/test";
import { DEMO_STATE } from "./paths";

setup("start one demo session for all tests", async ({ page }) => {
  await page.goto("/demo");
  const start = page.getByRole("button", { name: "Start the demo" });
  const end = page.getByRole("button", { name: "End demo" });
  await expect(start.or(end)).toBeVisible({ timeout: 150_000 });
  if (await start.isVisible()) await start.click();
  await expect(end).toBeVisible();
  await page.context().storageState({ path: DEMO_STATE });
});
