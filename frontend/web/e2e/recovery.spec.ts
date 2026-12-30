import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { waitForFiniteAnimations } from "./animations";
import type { Profile } from "../src/lib/api";

// Verification and recovery pages and the verification banner (T-W1.05), with a mocked backend.
const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: false,
  bio: null,
  home_area_id: null,
  username: "ada",
  display_name: "Ada Lovelace",
  interests: [],
  home_point: null,
  consents: [],
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ status: 200, json: { items: [] } }),
  );
});

async function expectNoAxeViolations(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  // Let colour and opacity transitions finish, or axe measures a half-faded control.
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map(
      (violation) =>
        `${violation.impact}: ${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
    ),
  ).toEqual([]);
}

const PAGES = [
  { path: "/forgot-password", heading: "Forgot password?", control: "Send reset link" },
  { path: "/reset-password#token=t", heading: "Reset your password", control: "Reset password" },
  { path: "/verify-email#token=t", heading: "Verify your email", control: "Verify email" },
];

for (const width of [375, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    for (const { path, heading, control } of PAGES) {
      test(`${path.split("#")[0]} at ${width}px in ${scheme} has no axe violations`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(page.getByRole("heading", { name: heading })).toBeVisible();
        await expect(page.getByRole("button", { name: control })).toBeEnabled();
        // The link secret leaves the address bar at once.
        expect(new URL(page.url()).hash).toBe("");
        await expectNoAxeViolations(page, width);
      });
    }

    test(`sign-in field errors at ${width}px in ${scheme} have no axe violations`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/login");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByLabel("Email or username")).toBeFocused();
      await expect(page.getByText("Fill in this field.")).toHaveCount(2);
      await expectNoAxeViolations(page, width);
    });

    test(`verification banner at ${width}px in ${scheme} has no axe violations`, async ({
      page,
    }) => {
      await page.route("**/api/v1/users/me", (route) =>
        route.fulfill({ status: 200, json: profile }),
      );
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.getByText(/Verify your email to create activities/)).toBeVisible();
      await expectNoAxeViolations(page, width);
    });
  }
}

test("recovery is reachable by keyboard from the sign-in form", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email or username").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Forgot password?" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Email address")).toBeFocused();
});

test("the banner's resend button works by keyboard", async ({ page }) => {
  await page.route("**/api/v1/users/me", (route) => route.fulfill({ status: 200, json: profile }));
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/auth/resend-verification", (route) =>
    route.fulfill({ status: 202, json: { status: "accepted" } }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const resend = page.getByRole("button", { name: "Resend verification email" });
  await resend.focus();
  await page.keyboard.press("Enter");
  // The page behind it can still have "Loading…" lines with the same role.
  await expect(
    page.getByRole("status").filter({ hasText: "We sent a new link to ada@example.com." }),
  ).toBeVisible();
});
