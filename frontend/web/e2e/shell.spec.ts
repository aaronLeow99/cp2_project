import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// The signed-in shell with a mocked session (page.route); no backend needed.
const profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  display_name: "Ada Lovelace",
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/users/me", (route) => route.fulfill({ status: 200, json: profile }));
});

// Width -> expected navigation shape (web_architecture section 8).
const SHAPES = [
  { width: 375, shape: "bottom bar", navWidth: 375 },
  { width: 768, shape: "icon rail", navWidth: 80 },
  { width: 1440, shape: "sidebar", navWidth: 264 },
];

for (const { width, shape, navWidth } of SHAPES) {
  for (const scheme of ["light", "dark"] as const) {
    test(`shell is a ${shape} at ${width}px in ${scheme} with no axe violations`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "For You" })).toBeVisible();
      await expect(page.locator("html")).toHaveClass(scheme === "dark" ? /dark/ : /^(?!.*dark)/);

      const bar = page.getByRole("navigation", { name: "Main" }).locator("xpath=..");
      const box = await bar.boundingBox();
      expect(box?.width).toBe(navWidth);
      if (shape === "bottom bar") expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(900);
      else expect(box?.x).toBe(0);

      const forYou = page.getByRole("link", { name: "For You" });
      await expect(forYou).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("button", { name: "Explore Coming soon" })).toBeVisible();
      if (shape === "sidebar") {
        await expect(page.getByText("Ada Lovelace")).toBeVisible();
        await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
      } else {
        await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
      }

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((violation) => `${violation.impact}: ${violation.id}`)).toEqual(
        [],
      );
    });
  }
}

test("skip link moves focus to the main content", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "For You" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});
