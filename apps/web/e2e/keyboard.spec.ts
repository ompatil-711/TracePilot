import { expect, test, type Page } from "@playwright/test";

const WAKE_MS = 150_000;

interface Focused {
  label: string;
  outlined: boolean;
}

async function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body) return { label: "<body>", outlined: true };
    const style = getComputedStyle(element);
    const label =
      element.getAttribute("aria-label") ??
      element.textContent?.trim().replace(/\s+/g, " ").slice(0, 60) ??
      element.tagName;
    return {
      label,
      outlined: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0,
    };
  });
}

async function tabTo(page: Page, name: RegExp, max = 40): Promise<void> {
  for (let step = 0; step < max; step++) {
    await page.keyboard.press("Tab");
    const now = await focused(page);
    expect(now.outlined, `no visible focus ring on "${now.label}"`).toBe(true);
    if (name.test(now.label)) return;
  }
  throw new Error(`Tab never reached ${String(name)}`);
}

test("home page works with the keyboard and always shows focus", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Server ready").first()).toBeVisible({ timeout: WAKE_MS });

  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);

  await tabTo(page, /^Portfolio/);
  await page.keyboard.press("Shift+Tab");
  await tabTo(page, /^Source on GitHub$/);
});

test("the demo can be used without a mouse", async ({ page }) => {
  await page.goto("/demo");
  const start = page.getByRole("button", { name: "Start the demo" });
  const end = page.getByRole("button", { name: "End demo" });
  await expect(start.or(end)).toBeVisible({ timeout: WAKE_MS });
  if (await start.isVisible()) {
    await start.focus();
    await page.keyboard.press("Enter");
  }
  await expect(end).toBeVisible();
  const issues = page.getByRole("region", { name: "Issues in the sample shop" });
  await expect(issues.getByRole("listitem").first()).toBeVisible();

  await tabTo(page, /^Run/);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Look for:").first()).toBeVisible({ timeout: 30_000 });

  await tabTo(page, /^(TypeError|LoginError|PaymentTimeoutError)/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/demo\/issues\//);

  await tabTo(page, /^Show \d+ library frame/);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /^Hide \d+ library frame/ })).toBeFocused();
});
