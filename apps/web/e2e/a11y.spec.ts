import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WAKE_MS = 150_000;

async function expectNoViolations(page: Page, include?: string) {
  let builder = new AxeBuilder({ page });
  if (include) builder = builder.include(include);
  const results = await builder.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = results.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact ?? "?"}): ${violation.help}\n` +
      violation.nodes.map((node) => `    ${node.target.join(" ")}`).join("\n"),
  );
  expect(summary, summary.join("\n")).toEqual([]);
}

test("home page has no WCAG 2.1 AA violations", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Server ready").first()).toBeVisible({ timeout: WAKE_MS });
  await page.waitForTimeout(3000);
  await expectNoViolations(page, "header");
  const sections = await page.locator("main > section").count();
  for (let index = 0; index < sections; index++) {
    const section = page.locator("main > section").nth(index);
    await section.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(1200);
    await expectNoViolations(page, `main > section:nth-of-type(${index + 1})`);
  }
  await expectNoViolations(page, "footer");
});

test("not-found page has no violations", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: /page not found/i })).toBeVisible();
  await expectNoViolations(page);
});

test("login and signup pages have no violations, with errors shown", async ({ page }) => {
  for (const [path, submit] of [
    ["/login", "Log in"],
    ["/signup", "Create account"],
  ] as const) {
    await page.goto(path);
    await expectNoViolations(page);
    await page.getByRole("button", { name: submit, exact: true }).click();
    await expect(page.locator("[aria-invalid=true]").first()).toBeVisible();
    await expectNoViolations(page);
  }
});

test("demo and issue detail have no violations", async ({ page }) => {
  await page.goto("/demo");
  const start = page.getByRole("button", { name: "Start the demo" });
  const end = page.getByRole("button", { name: "End demo" });
  await expect(start.or(end)).toBeVisible({ timeout: WAKE_MS });
  await expectNoViolations(page);

  if (await start.isVisible()) await start.click();
  const issues = page.getByRole("region", { name: "Issues in the sample shop" });
  await expect(issues.getByRole("listitem").first()).toBeVisible();
  await expectNoViolations(page);

  await issues.getByRole("link").first().click();
  await expect(page.getByRole("list", { name: /stack frames/i })).toBeVisible();
  await page
    .getByRole("button", { name: /show \d+ library frame/i })
    .first()
    .click();
  await expect(page.getByRole("figure", { name: /^Events, last/ })).toBeVisible();
  await expectNoViolations(page);

  const resolve = page.getByRole("button", { name: "Resolve" });
  if (await resolve.isVisible()) {
    await resolve.click();
    await expect(page.getByLabel(/how was it fixed/i)).toBeFocused();
    await expectNoViolations(page);
    await page.getByRole("button", { name: "Cancel" }).click();
  }
});

test("demo overview has no violations", async ({ page }) => {
  await page.goto("/demo/overview");
  const start = page.getByRole("button", { name: "Start the demo" });
  const heading = page.getByRole("heading", { name: "Overview" });
  await expect(start.or(heading)).toBeVisible({ timeout: WAKE_MS });
  if (await start.isVisible()) {
    await expectNoViolations(page);
    await start.click();
  }
  await expect(page.getByRole("figure", { name: "Events per day" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Noisiest open issues" })).toBeVisible();
  await expectNoViolations(page);
});

test("demo issue list has no violations", async ({ page }) => {
  await page.goto("/demo/issues?status=all");
  const start = page.getByRole("button", { name: "Start the demo" });
  const heading = page.getByRole("heading", { name: "Issues", level: 1 });
  await expect(start.or(heading)).toBeVisible({ timeout: WAKE_MS });
  if (await start.isVisible()) await start.click();
  await expect(page.getByText(/issues? shown/)).toBeVisible();
  await expectNoViolations(page);
});
