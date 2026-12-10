import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Smoke test only: every API call is answered by page.route, so no backend is needed. Phase exit
// journeys in docs/plans/web-roadmap.md run against the real backend (`make dev`).
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "AUTH_REQUIRED", message: "Sign in." } },
    }),
  );
});

for (const width of [375, 1440]) {
  test(`login page renders and has no axe violations at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in to GatherX" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations.map((violation) => `${violation.impact}: ${violation.id}`)).toEqual(
      [],
    );
  });
}

test("signed-out visitors to / land on /login?next=/", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?next=%2F$/);
  await expect(page.getByRole("heading", { name: "Sign in to GatherX" })).toBeVisible();
});

test("status route loads in the browser", async ({ page }) => {
  await page.route("**/health/ready", (route) =>
    route.fulfill({ status: 200, json: { status: "ok", db: "ok", redis: "ok" } }),
  );
  await page.goto("/status");
  await expect(page.getByText("db ok, redis ok")).toBeVisible();
});
