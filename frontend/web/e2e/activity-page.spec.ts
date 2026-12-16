import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// The activity page (T-W2.06) with a mocked backend (page.route).
const AREA = "00000000-0000-4000-8000-000000000020";
const STATE = "00000000-0000-4000-8000-000000000021";
const VIEWER = "00000000-0000-4000-8000-000000000001";
const profile = {
  id: VIEWER,
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: AREA,
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};
const regions = [
  { id: STATE, parent_id: null, level: "state", code: "kl", name: "Kuala Lumpur", sort_order: 0 },
  { id: AREA, parent_id: STATE, level: "area", code: "cheras", name: "Cheras", sort_order: 0 },
];
const badminton = {
  id: "00000000-0000-4000-8000-000000000031",
  code: "badminton",
  name: "badminton",
  icon: "feather",
  cover_color_key: "green",
  is_pilot: true,
  is_outdoor: false,
  is_team_based: false,
  sort_order: 1,
};
const ADDRESS = "Dewan Komuniti Cheras, Jalan Cheras 9, 56100 Kuala Lumpur";
const MAPS = "https://www.google.com/maps/search/?api=1&query=Cheras+community+hall";

function activity(member: boolean) {
  return {
    id: "00000000-0000-4000-8000-000000000101",
    public_slug: "Game1abcde",
    title: "Doubles night, intermediate",
    description: "Shuttles provided.\nBring indoor shoes and water.",
    category_id: badminton.id,
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: "Mei Ling",
    status: "published",
    starts_at: "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    skill_min: 2,
    skill_max: 4,
    fee_minor_units: 1200,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: 3,
    waitlist_count: 0,
    cancelled_at: null,
    version: 1,
    venue: {
      id: "00000000-0000-4000-8000-000000000050",
      name: "Cheras community hall",
      address: member ? ADDRESS : null,
      area_id: AREA,
      latitude: 3.1,
      longitude: 101.7,
      location_precision: member ? "exact" : "area",
      maps_url: member ? MAPS : null,
    },
  };
}

async function mockBackend(page: Page, { member = false, signedIn = true } = {}) {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/users/me", (route) =>
    signedIn
      ? route.fulfill({ json: profile })
      : route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } }),
  );
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: regions } }));
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: [badminton] } }),
  );
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [badminton.id], is_default: true } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) => {
    const forActivity = new URL(route.request().url()).searchParams.has("activity_id");
    const items =
      member && forActivity
        ? [
            {
              id: "00000000-0000-4000-8000-000000000201",
              activity_id: activity(member).id,
              status: "confirmed",
              version: 1,
              queued_at: "2099-12-01T00:00:00Z",
              offer_expires_at: null,
              activity_title: activity(member).title,
              activity_starts_at: activity(member).starts_at,
            },
          ]
        : [];
    return route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [activity(member)], next_cursor: null } }),
  );
  await page.route("**/api/v1/activities/Game1abcde", (route) =>
    route.fulfill({ json: activity(member) }),
  );
  await page.route("**/api/v1/recommendations", (route) =>
    route.fulfill({
      json: {
        recommendation_id: "00000000-0000-4000-8000-000000000060",
        items: [
          {
            impression_id: "00000000-0000-4000-8000-000000000070",
            position: 1,
            activity: activity(member),
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/recommendations/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
}

const title = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Doubles night, intermediate" });

test("a For You card opens the activity page, and a reload keeps it", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page
    .getByRole("region", { name: "Picked for you" })
    .getByRole("link", { name: /Doubles night/ })
    .click();
  await expect(page).toHaveURL(/\/a\/Game1abcde$/);
  await expect(title(page)).toBeVisible();
  await expect(page.getByText("The address is shown once you have a place.")).toBeVisible();
  await expect(page.getByText(ADDRESS)).toHaveCount(0);

  await page.reload();
  await expect(title(page)).toBeVisible();
});

test("a signed-out visitor goes to sign in with the page as next", async ({ page }) => {
  await mockBackend(page, { signedIn: false });
  await page.goto("/a/Game1abcde");
  await expect(page.getByRole("heading", { name: "Sign in to GatherX" })).toBeVisible();
  await expect(page).toHaveURL(/\/login\?next=%2Fa%2FGame1abcde$/);
});

test("a member sees the address and reaches the Maps link by keyboard", async ({ page }) => {
  await mockBackend(page, { member: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/a/Game1abcde");
  await expect(title(page)).toBeVisible();
  await expect(page.getByText(ADDRESS)).toBeVisible();
  await expect(page.getByText("You're in")).toBeVisible();

  const maps = page.getByRole("link", { name: "Open in Maps" });
  await expect(maps).toHaveAttribute("href", MAPS);
  for (
    let step = 0;
    step < 30 && !(await maps.evaluate((el) => el === document.activeElement));
    step++
  ) {
    await page.keyboard.press("Tab");
  }
  await expect(maps).toBeFocused();
  // Nothing on the page is wider than a 375 px phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const width of [375, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the activity page has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page, { member: true });
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/a/Game1abcde");
      await expect(title(page)).toBeVisible();
      await expect(page.getByText("You're in")).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
    });
  }
}
