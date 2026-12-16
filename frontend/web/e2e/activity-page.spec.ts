import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const id = "00000000-0000-4000-8000-000000000001";
const activity = {
  id,
  public_slug: "futsal1010",
  organiser_id: "host",
  organiser_name: "Aisyah Harun",
  maps_url: null,
  category_id: "futsal",
  title: "Saturday futsal at Cheras",
  description: "Bring court shoes.\nWe will meet before kickoff.",
  starts_at: "2046-12-22T10:00:00Z",
  ends_at: "2046-12-22T12:00:00Z",
  min_players: 8,
  max_players: 8,
  confirmed_count: 6,
  waitlist_count: 1,
  waitlist_capacity: 4,
  fee_minor_units: 1200,
  currency: "MYR",
  skill_min: 2,
  skill_max: 4,
  status: "published",
  version: 1,
  cancelled_at: null,
  venue: {
    id: "venue",
    area_id: "area",
    name: "Cheras community hall",
    address: null,
    location_precision: "area",
  },
};
const member = {
  ...activity,
  maps_url: "https://www.google.com/maps/search/?api=1&query=Cheras+community+hall",
  venue: { ...activity.venue, address: "12 Jalan Cheras", location_precision: "exact" },
};
const profile = {
  id: "viewer",
  email: "viewer@example.com",
  email_verified: true,
  username: "viewer",
  display_name: "Viewer",
  home_area_id: "area",
  roles: ["participant"],
  interests: [],
};
const path = `/a/${activity.public_slug}`;

async function mockBackend(page: Page, isMember = false, signedIn = true) {
  let signedInNow = signedIn;
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404 }));
  await page.route("**/api/v1/users/me", (route) =>
    signedInNow ? route.fulfill({ json: profile }) : route.fulfill({ status: 401, json: {} }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/auth/login", (route) => {
    signedInNow = true;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({
      json: {
        items: [
          { id: "futsal", code: "futsal", name: "Futsal", icon: "goal", cover_color_key: "orange" },
        ],
      },
    }),
  );
  await page.route("**/api/v1/regions", (route) =>
    route.fulfill({
      json: { items: [{ id: "area", parent_id: null, name: "Cheras", level: "area" }] },
    }),
  );
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [], is_default: true } }),
  );
  await page.route("**/api/v1/recommendations", (route) =>
    route.fulfill({
      json: {
        recommendation_id: "fixture",
        items: [{ impression_id: null, position: 1, activity }],
      },
    }),
  );
  await page.route(`**/api/v1/activities/${activity.public_slug}`, (route) =>
    route.fulfill({ json: isMember ? member : activity }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) => {
    const activityId = new URL(route.request().url()).searchParams.get("activity_id");
    return route.fulfill({
      json: {
        items:
          isMember && activityId === id ? [{ status: "confirmed", offer_expires_at: null }] : [],
        next_cursor: null,
      },
    });
  });
}

test("opens the detail route from For You and reloads it", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/");
  await page.getByRole("link", { name: new RegExp(activity.title) }).click();
  await expect(page).toHaveURL(path);
  await expect(page.getByRole("heading", { name: activity.title })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: activity.title })).toBeVisible();
});

test("returns to the activity after signing in", async ({ page }) => {
  await mockBackend(page, false, false);
  let details = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === `/api/v1/activities/${activity.public_slug}`) details++;
  });
  await page.goto(path);
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(path)}`);
  await page.getByLabel("Email or username").fill("viewer");
  await page.getByLabel("Password").fill("valid-password-123");
  expect(details).toBe(0);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(path);
  await expect(page.getByRole("heading", { name: activity.title })).toBeVisible();
});

test("distinguishes missing activities from a failed request and retries", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/a/missing");
  await expect(page.getByRole("heading", { name: "Activity not found" })).toBeVisible();
  await page.route(
    `**/api/v1/activities/${activity.public_slug}`,
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto(path);
  await expect(page.getByRole("alert")).toHaveText("Could not load this activity.");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: activity.title })).toBeVisible();
});

test("shows an offer deadline and no waitlist for a current seat holder", async ({ page }) => {
  await mockBackend(page, true);
  await page.route(`**/api/v1/activities/${activity.public_slug}`, (route) =>
    route.fulfill({ json: { ...member, waitlist_capacity: 0, waitlist_count: 0 } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) =>
    route.fulfill({
      json: {
        items: [{ status: "offered", offer_expires_at: activity.starts_at }],
        next_cursor: null,
      },
    }),
  );
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Your place" })).toBeVisible();
  await expect(page.getByText(/A place is offered to you until .*18:00/)).toBeVisible();
  await expect(page.getByText("No waitlist")).toBeVisible();
});

for (const [status, message] of [
  ["cancelled", "This activity was cancelled."],
  ["completed", "This activity has ended."],
] as const) {
  test(`shows ${status} activities to a former participant without a place`, async ({ page }) => {
    await mockBackend(page);
    await page.route(`**/api/v1/activities/${activity.public_slug}`, (route) =>
      route.fulfill({ json: { ...activity, status } }),
    );
    await page.route("**/api/v1/users/me/rsvps?*", (route) =>
      route.fulfill({
        json: { items: [{ status: "cancelled", offer_expires_at: null }], next_cursor: null },
      }),
    );
    await page.goto(path);
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByText(/more players needed/)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Your place" })).toHaveCount(0);
  });
}

for (const [language, precision] of [
  ["zh-CN", "大致区域"],
  ["ms", "Kawasan anggaran"],
] as const) {
  test.describe(language, () => {
    test.use({ locale: language, viewport: { width: 375, height: 812 } });
    test("shows the localized approximate area within the phone layout", async ({ page }) => {
      await mockBackend(page);
      await page.goto(path);
      await expect(page.getByText(precision, { exact: true })).toBeVisible();
      await expect(page.getByText("6/8", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    });
  });
}

for (const width of [375, 768, 1440]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`Activity details at ${width}px in ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await mockBackend(page, true);
      await page.goto(path);
      await expect(page.getByText("6/8", { exact: true })).toBeVisible();
      await expect(page.getByText("2 more players needed to go ahead")).toBeVisible();
      await expect(page.getByText("12 Jalan Cheras")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Your place" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Join$/ })).toHaveCount(0);
      const details = page.getByRole("article");
      const maps = details.getByRole("link", { name: "Open in Google Maps" });
      await expect(maps).toHaveAttribute("href", member.maps_url);
      await details.getByRole("heading", { level: 1 }).click();
      await page.keyboard.press("Tab");
      await expect(maps).toBeFocused();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        results.violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target)]),
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      await mockBackend(page);
      await page.reload();
      await expect(page.getByText("Approximate area")).toBeVisible();
      await expect(maps).toHaveCount(0);
      await expect(page.getByText("12 Jalan Cheras")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Your place" })).toHaveCount(0);
    });
  }
}
