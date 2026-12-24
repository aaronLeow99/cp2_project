import { execSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { Profile } from "../src/lib/api";

/*
 * Review screenshots, not assertions on pixels. Skipped unless SCREENSHOTS=1:
 *   SCREENSHOTS=1 pnpm --filter web exec playwright test e2e/screenshots.spec.ts
 * Files go to frontend/web/screenshots/<short commit hash>/ (git-ignored). The backend is mocked
 * with page.route, as in smoke.spec.ts.
 */
test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");

const commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
const dir = path.join(import.meta.dirname, "..", "screenshots", commit);
const WIDTHS = [375, 768, 1440];
const SCHEMES = ["light", "dark"] as const;

const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  bio: null,
  home_area_id: null,
  username: "ada",
  display_name: "Ada Lovelace",
  interests: [],
  home_point: null,
  consents: [],
};

const categories = [
  "fitness-wellness",
  "sports",
  "tabletop-games",
  "video-games",
  "music-performance",
  "outdoor-adventure",
].map((code, index) => ({
  id: `00000000-0000-4000-8000-00000000001${index}`,
  code,
  name: code,
  icon: "circle",
  is_pilot: index < 3,
  is_outdoor: false,
  asks_level: true,
  sort_order: index,
}));

async function setUp(
  page: Page,
  signedIn: boolean,
  width: number,
  scheme: string,
  me: typeof profile = profile,
) {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ status: 200, json: { items: categories } }),
  );
  if (signedIn) {
    await page.route("**/api/v1/users/me", (route) => route.fulfill({ status: 200, json: me }));
  }
  await page.emulateMedia({ colorScheme: scheme as "light" | "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
}

for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    // The sign-in page is reviewed in light only (owner, 2026-12-11).
    test(`sign-in ${width} ${scheme}`, async ({ page }) => {
      test.skip(scheme === "dark", "sign-in is reviewed in light only");
      await setUp(page, false, width, scheme);
      await page.goto("/login");
      await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
      await page.screenshot({
        path: path.join(dir, `login-${width}-${scheme}.png`),
        fullPage: true,
      });
    });

    test(`sign-in errors ${width} ${scheme}`, async ({ page }) => {
      test.skip(scheme === "dark", "sign-in is reviewed in light only");
      await setUp(page, false, width, scheme);
      await page.goto("/login");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByLabel("Email or username")).toHaveAttribute("aria-invalid", "true");
      await page.screenshot({
        path: path.join(dir, `login-errors-${width}-${scheme}.png`),
        fullPage: true,
      });
    });

    test(`register ${width} ${scheme}`, async ({ page }) => {
      await setUp(page, false, width, scheme);
      await page.goto("/signup");
      await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
      await page.screenshot({
        path: path.join(dir, `register-${width}-${scheme}.png`),
        fullPage: true,
      });
    });

    test(`shell ${width} ${scheme}`, async ({ page }) => {
      await setUp(page, true, width, scheme);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "For You", exact: true })).toBeVisible();
      await page.screenshot({
        path: path.join(dir, `shell-${width}-${scheme}.png`),
        fullPage: true,
      });
    });
  }

  for (const width of WIDTHS) {
    test(`verification banner ${width} ${scheme}`, async ({ page }) => {
      await setUp(page, true, width, scheme, { ...profile, email_verified: false });
      await page.goto("/");
      await expect(page.getByText(/Verify your email to create activities/)).toBeVisible();
      await page.screenshot({
        path: path.join(dir, `verify-banner-${width}-${scheme}.png`),
        fullPage: true,
      });
    });

    for (const [name, url, heading] of [
      ["forgot-password", "/forgot-password", "Forgot password?"],
      ["reset-password", "/reset-password#token=t", "Reset your password"],
      ["verify-email", "/verify-email#token=t", "Verify your email"],
    ] as const) {
      test(`${name} ${width} ${scheme}`, async ({ page }) => {
        await setUp(page, false, width, scheme);
        await page.goto(url);
        await expect(page.getByRole("heading", { name: heading })).toBeVisible();
        await page.screenshot({
          path: path.join(dir, `${name}-${width}-${scheme}.png`),
          fullPage: true,
        });
      });
    }
  }

  for (const width of [768, 1440]) {
    test(`account menu ${width} ${scheme}`, async ({ page }) => {
      await setUp(page, true, width, scheme);
      await page.goto("/");
      await page.getByRole("button", { name: /Ada Lovelace/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.screenshot({ path: path.join(dir, `menu-${width}-${scheme}.png`) });
    });
  }

  test(`account drawer 375 ${scheme}`, async ({ page }) => {
    await setUp(page, true, 375, scheme);
    await page.goto("/");
    await page.getByRole("button", { name: "Account" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.screenshot({ path: path.join(dir, `drawer-375-${scheme}.png`) });
  });
}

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

/** /onboarding (T-W1.06): empty, filled in, and with the username taken. */
for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    for (const state of ["empty", "filled", "taken"] as const) {
      test(`onboarding ${state} ${width} ${scheme}`, async ({ page }) => {
        await setUp(page, true, width, scheme, { ...profile, username: null } as typeof profile);
        await page.route("**/api/v1/regions", (route) =>
          route.fulfill({ status: 200, json: { items: regions } }),
        );
        await page.route("**/api/v1/auth/csrf", (route) =>
          route.fulfill({
            status: 204,
            headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
          }),
        );
        await page.route("**/api/v1/users/me/interests", (route) =>
          route.fulfill({ status: 200, json: route.request().postDataJSON() }),
        );
        await page.goto("/");
        await expect(page.getByRole("heading", { name: "Set up your profile" })).toBeVisible();
        if (state !== "empty") {
          await page.getByLabel("Username").fill("ada_lovelace");
          await page.getByLabel("State").selectOption("Selangor");
          await page.getByLabel("Area").selectOption("Petaling Jaya");
          for (const [name, level] of [
            ["Fitness & Wellness", "Intermediate"],
            ["Tabletop Games", "Beginner"],
          ]) {
            await page.getByRole("checkbox", { name }).check();
            await page
              .getByRole("group", { name: `Your level in ${name}` })
              .getByText(level)
              .click();
          }
        }
        if (state === "taken") {
          await page.route("**/api/v1/users/me", (route) =>
            route.request().method() === "PATCH"
              ? route.fulfill({
                  status: 409,
                  json: { error: { code: "USERNAME_TAKEN", message: "x" } },
                })
              : route.fallback(),
          );
          await page.getByRole("button", { name: "Continue" }).click();
          await expect(
            page.getByText("This username is not available. Try another."),
          ).toBeVisible();
        }
        await page.screenshot({
          path: path.join(dir, `onboarding-${state}-${width}-${scheme}.png`),
          fullPage: true,
        });
      });
    }
  }
}
