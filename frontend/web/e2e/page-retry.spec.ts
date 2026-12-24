import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Manifest } from "vite";
import { activity, VISITOR } from "./activity-mock";
import { useProductionCsp } from "./production-csp";

/*
 * The code of a page cannot be downloaded. The built files are used: in development every module is
 * a request of its own.
 */

const FAILED = "This page could not be loaded.";
const TEXT_FAILED = "The page language could not be loaded.";

function chunk(source: string) {
  const manifest: Manifest = JSON.parse(
    readFileSync(path.join(import.meta.dirname, "../dist/.vite/manifest.json"), "utf8"),
  );
  expect(manifest[source]?.isDynamicEntry).toBe(true);
  return `/${manifest[source]?.file}`;
}

async function mockBackend(page: Page, signedIn: boolean) {
  await page.route("**/api/v1/**", (route) => {
    const name = new URL(route.request().url()).pathname.replace("/api/v1/", "");
    if (name === "auth/csrf") return route.fulfill({ status: 204 });
    if (name === "users/me")
      return signedIn
        ? route.fulfill({
            json: {
              id: "profile-1",
              email: "ada@example.com",
              email_verified: true,
              username: "ada",
              display_name: "Ada",
              interests: [],
              home_point: null,
              consents: [],
            },
          })
        : route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } });
    if (name === "users/me/settings")
      return route.fulfill({ json: { theme: "light", locale: "en" } });
    if (name === "users/ada/stats")
      return route.fulfill({ json: { heatmap: [], categories: [], show_up_rate: null } });
    if (name === "users/ada")
      return route.fulfill({
        json: {
          username: "ada",
          display_name: "Ada",
          bio: null,
          avatar_url: null,
          banner_url: null,
          home_area_name: null,
          member_since: "2026-02-15T00:00:00Z",
          relation: "self",
          profile_visibility: "everyone",
        },
      });
    return route.fulfill({
      json: { items: [], sections: [], next_cursor: null, total_count: 0, unread_count: 0 },
    });
  });
  await useProductionCsp(page);
}

/** How often the browser asked for the page itself. */
function countDocuments(page: Page) {
  const seen = { count: 0 };
  page.on("request", (request) => {
    if (request.isNavigationRequest()) seen.count += 1;
  });
  return seen;
}

for (const { name, source, address, signedIn, title } of [
  {
    name: "a page inside the app",
    source: "src/routes/ExploreRoute.tsx",
    address: "/explore",
    signedIn: true,
    title: "Explore",
  },
  {
    name: "the sign-in page",
    source: "src/routes/LoginRoute.tsx",
    address: "/login",
    signedIn: false,
    title: "Sign in to GatherX",
  },
]) {
  test.describe(name, () => {
    const heading = (page: Page) => page.getByRole("heading", { name: title, exact: true });
    const retry = (page: Page) => page.getByRole("button", { name: "Retry" });

    test("Retry downloads the code again, without loading the whole page", async ({ page }) => {
      await mockBackend(page, signedIn);
      let online = false;
      await page.route(`**${chunk(source)}`, (route) =>
        online ? route.fallback() : route.abort(),
      );
      const documents = countDocuments(page);
      await page.goto(address);
      await expect(page.getByText(FAILED)).toBeVisible();
      if (signedIn)
        await expect(page.getByRole("link", { name: "Home", exact: true }).first()).toBeVisible();
      online = true;
      await retry(page).click();
      await expect(heading(page)).toBeVisible();
      expect(documents.count).toBe(1);
    });

    test("Retry loads the whole page when the browser keeps the failure", async ({ page }) => {
      // Safari and older browsers answer the second import from memory. Chromium does not, so the
      // file keeps failing here until the page itself is loaded again.
      await mockBackend(page, signedIn);
      const documents = countDocuments(page);
      await page.route(`**${chunk(source)}`, (route) =>
        documents.count > 1 ? route.fallback() : route.abort(),
      );
      await page.goto(address);
      await expect(page.getByText(FAILED)).toBeVisible();
      // It never happens by itself.
      await page.waitForTimeout(1500);
      expect(documents.count).toBe(1);
      await retry(page).click();
      await expect(heading(page)).toBeVisible();
      expect(documents.count).toBe(2);
    });

    test("without a connection the message stays, never an empty page", async ({ page }) => {
      await mockBackend(page, signedIn);
      let online = false;
      await page.route(`**${chunk(source)}`, (route) =>
        online ? route.fallback() : route.abort("internetdisconnected"),
      );
      const documents = countDocuments(page);
      await page.goto(address);
      await expect(page.getByText(FAILED)).toBeVisible();
      // The check whether the server answers asks for the page's own address.
      await page.route(`http://localhost:4175${address}`, (route) =>
        online ? route.fallback() : route.abort("internetdisconnected"),
      );
      await retry(page).click();
      await expect(retry(page)).not.toHaveAttribute("aria-busy", "true");
      await expect(page.getByText(FAILED)).toBeVisible();
      expect(documents.count).toBe(1);
      online = true;
      await retry(page).click();
      await expect(heading(page)).toBeVisible();
    });
  });
}

test("a press on Retry never reloads the page the person went to after it", async ({ page }) => {
  await mockBackend(page, true);
  await page.route(`**${chunk("src/routes/ExploreRoute.tsx")}`, (route) => route.abort());
  const documents = countDocuments(page);
  await page.goto("/explore");
  await expect(page.getByText(FAILED)).toBeVisible();
  // The answer whether the server can be reached takes until after the person has left.
  let answer!: () => void;
  const slow = new Promise<void>((resolve) => (answer = resolve));
  let asked = 0;
  await page.route("http://localhost:4175/explore", async (route) => {
    asked += 1;
    await slow;
    await route.fallback().catch(() => undefined);
  });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => asked).toBe(1);
  await page.getByRole("link", { name: "Home", exact: true }).first().click();
  const heading = page.getByRole("heading", { name: "Home", level: 1 });
  await expect(heading).toBeVisible();
  answer();
  await page.waitForTimeout(1000);
  await expect(heading).toBeVisible();
  expect(documents.count).toBe(1);
});

for (const { name, address, signedIn, text, title } of [
  { name: "Home", address: "/", signedIn: true, text: "home", title: "Home" },
  {
    name: "the sign-in page",
    address: "/login",
    signedIn: false,
    text: "categories",
    title: "Sign in to GatherX",
  },
]) {
  test(`the text of ${name}: Retry loads the whole page when the file keeps failing`, async ({
    page,
  }) => {
    await mockBackend(page, signedIn);
    const documents = countDocuments(page);
    await page.route(`**${chunk(`../shared/i18n/en/${text}.json`)}`, (route) =>
      documents.count > 1 ? route.fallback() : route.abort(),
    );
    await page.goto(address);
    await expect(page.getByText(TEXT_FAILED)).toBeVisible();
    expect(documents.count).toBe(1);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible();
    expect(documents.count).toBe(2);
  });
}

test("the text of Edit profile: Retry stays on the page, however often it fails", async ({
  page,
}) => {
  await mockBackend(page, true);
  const documents = countDocuments(page);
  let online = false;
  let asked = 0;
  await page.route(`**${chunk("../shared/i18n/en/settings.json")}`, (route) => {
    asked += 1;
    return online ? route.fallback() : route.abort();
  });
  await page.goto("/u/ada");
  await page.getByRole("button", { name: "Edit profile" }).click();
  await expect(page.getByText(TEXT_FAILED)).toBeVisible();
  for (const times of [2, 3]) {
    await page.getByRole("button", { name: "Retry" }).click();
    await expect.poll(() => asked).toBe(times);
    await expect(page.getByText(TEXT_FAILED)).toBeVisible();
  }
  await page.waitForTimeout(500);
  expect(documents.count).toBe(1);
  await expect(page.getByRole("heading", { name: "Ada", level: 1 })).toBeVisible();
  online = true;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("dialog", { name: "Edit profile" })).toBeVisible();
  expect(documents.count).toBe(1);
});

test("a press on Retry in the activity panel leaves the list alone once the panel is closed", async ({
  page,
}) => {
  await mockBackend(page, true);
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [activity(VISITOR)], next_cursor: null } }),
  );
  await page.route(`**${chunk("src/features/activities/components/ActivityPanel.tsx")}`, (route) =>
    route.abort(),
  );
  const documents = countDocuments(page);
  await page.goto("/explore?price=paid");
  await page.getByRole("link", { name: /Doubles night/ }).click();
  await expect(page.getByRole("dialog").getByText(FAILED)).toBeVisible();
  let answer!: () => void;
  const slow = new Promise<void>((resolve) => (answer = resolve));
  let asked = 0;
  await page.route("http://localhost:4175/a/Game1abcde", async (route) => {
    asked += 1;
    await slow;
    await route.fallback().catch(() => undefined);
  });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => asked).toBe(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/explore\?price=paid$/);
  answer();
  await page.waitForTimeout(1000);
  expect(documents.count).toBe(1);
  await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
});
