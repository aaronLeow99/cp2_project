import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { waitForFiniteAnimations } from "./animations";

// Smoke test only: every API call is answered by page.route, so no backend is needed. Phase exit
// journeys in docs/architecture/web_architecture.md section 15 run against the real backend (`make dev`).
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "AUTH_REQUIRED", message: "Sign in." } },
    }),
  );
});

const categories = ["fitness-wellness", "sports", "tabletop-games", "video-games"].map(
  (code, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index}`,
    code,
    name: code,
    icon: "circle",
    is_pilot: index < 3,
    is_outdoor: false,
    asks_level: true,
    sort_order: index,
  }),
);

for (const width of [375, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`login page at ${width}px in ${scheme} has no axe violations`, async ({ page }) => {
      await page.route("**/api/v1/categories", (route) =>
        route.fulfill({ status: 200, json: { items: categories } }),
      );
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/login");
      await expect(page.getByRole("heading", { name: "Sign in to GatherX" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
      await expect(page.getByRole("list", { name: "Activity types" })).toBeVisible();
      // The QR card from 1024 px, a download link below that.
      const qr = page.getByRole("img", { name: "QR code to download the GatherX Android app" });
      const link = page.getByRole("link", { name: "Download GatherX for Android" });
      if (width >= 1024) {
        await expect(qr).toBeVisible();
        await expect(link).toBeHidden();
      } else {
        await expect(qr).toBeHidden();
        await expect(link).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      // Let colour and opacity transitions finish, or axe measures a half-faded control.
      await waitForFiniteAnimations(page);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      // Violation ids with the failing elements, so a failure names what to fix.
      expect(
        results.violations.map(
          (violation) =>
            `${violation.impact}: ${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
        ),
      ).toEqual([]);
    });
  }
}

for (const [path, name] of [
  ["/login", "Sign in"],
  ["/signup", "Create account"],
  ["/forgot-password", "Send reset link"],
  ["/reset-password#token=t", "Reset password"],
  ["/verify-email#token=t", "Verify email"],
]) {
  test(`the main button of ${path.split("#")[0]} has the aurora, and its field has none`, async ({
    page,
  }) => {
    await page.goto(path);
    const ring = (selector: ReturnType<typeof page.getByRole>) =>
      selector.evaluate((node) => {
        const { content, opacity } = getComputedStyle(node, "::after");
        return content === "none" ? "none" : opacity;
      });
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeEnabled();
    expect(await ring(button)).toBe("0");
    await button.hover();
    await expect.poll(() => ring(button)).toBe("1");
    const field = page.getByRole("textbox").first();
    if (await field.count()) {
      await field.hover();
      expect(await ring(field)).toBe("none");
    }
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
