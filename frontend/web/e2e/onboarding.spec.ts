import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { Profile } from "../src/lib/api";

/*
 * Onboarding (T-W1.06) with a mocked backend: sign in -> /onboarding -> the app. The same flow
 * on the real stack (sign up, verify in Mailpit, onboard) is T-W8.07; the backend Mailpit smoke
 * test covers verification until then.
 */
const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  username: null as string | null,
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: null as string | null,
  interests: [],
  home_point: null,
  consents: [],
};
const regions = [
  ["10000000-0000-4000-8000-000000000000", null, "country", "Malaysia"],
  [
    "10000000-0000-4000-8000-000000000001",
    "10000000-0000-4000-8000-000000000000",
    "state",
    "Selangor",
  ],
  [
    "10000000-0000-4000-8000-000000000002",
    "10000000-0000-4000-8000-000000000001",
    "area",
    "Petaling Jaya",
  ],
].map(([id, parent_id, level, name], index) => ({
  id,
  parent_id,
  level,
  code: String(name).toLowerCase(),
  name,
  sort_order: index,
}));
const categories = ["fitness-wellness", "sports", "tabletop-games"].map((code, index) => ({
  id: `20000000-0000-4000-8000-00000000000${index}`,
  code,
  name: code,
  icon: "circle",
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
  sort_order: index,
}));

/** A backend where the user signs in without a username and onboarding sets one. */
async function mockBackend(page: Page, { signedIn = false } = {}) {
  let session: typeof profile | null = signedIn ? profile : null;
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/auth/login", (route) => {
    session = profile;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/users/me", (route) => {
    if (route.request().method() === "PATCH") {
      session = { ...profile, ...(route.request().postDataJSON() as object) };
    }
    return session
      ? route.fulfill({ status: 200, json: session })
      : route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } });
  });
  await page.route("**/api/v1/users/me/interests", (route) =>
    route.fulfill({ status: 200, json: route.request().postDataJSON() }),
  );
  await page.route("**/api/v1/regions", (route) =>
    route.fulfill({ status: 200, json: { items: regions } }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ status: 200, json: { items: categories } }),
  );
}

test("a new account signs in, onboards and lands where it was heading", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?next=%2F$/);
  await page.getByLabel("Email or username").fill("ada@example.com");
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/onboarding\?next=%2F$/);
  await page.getByLabel("Username").fill("ada_lovelace");
  await page.getByLabel("State").selectOption("Selangor");
  await page.getByLabel("Area").selectOption("Petaling Jaya");
  await page.getByRole("checkbox", { name: "Fitness & Wellness" }).check();
  // No level is asked: a participant gives one per activity on joining (PR 6).
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "For You", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("onboarding works by keyboard", async ({ page }) => {
  await mockBackend(page, { signedIn: true });
  await page.goto("/onboarding");
  await page.getByLabel("Username").focus();
  await page.keyboard.type("ada_lovelace");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("State")).toBeFocused();
  await page.getByLabel("State").selectOption("Selangor");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Area")).toBeFocused();
  await page.getByLabel("Area").selectOption("Petaling Jaya");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("checkbox", { name: "Fitness & Wellness" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox", { name: "Fitness & Wellness" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("checkbox", { name: "Sports" })).toBeFocused();
  await page.getByRole("button", { name: "Continue" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "For You", exact: true })).toBeVisible();
});

test("the main button of the first setup has the aurora", async ({ page }) => {
  await mockBackend(page, { signedIn: true });
  await page.goto("/onboarding");
  const button = page.getByRole("button", { name: "Continue" });
  const ring = () => button.evaluate((node) => getComputedStyle(node, "::after").opacity);
  await expect(button).toBeEnabled();
  expect(await ring()).toBe("0");
  await button.hover();
  await expect.poll(ring).toBe("1");
});

async function expectNoAxeViolations(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((item) => item.effect?.getComputedTiming().endTime !== Infinity)
        .map((item) => item.finished),
    ),
  );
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

for (const width of [375, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`onboarding at ${width}px in ${scheme} has no axe violations`, async ({ page }) => {
      await mockBackend(page, { signedIn: true });
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/onboarding");
      await page.getByRole("checkbox", { name: "Fitness & Wellness" }).check();
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByLabel("Username")).toBeFocused();
      await expect(page.getByLabel("Username")).toHaveAttribute("aria-invalid", "true");
      await expectNoAxeViolations(page, width);
    });
  }
}
