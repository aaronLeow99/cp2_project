import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import type { Profile } from "../src/lib/api";

// For You with a mocked backend (page.route): cards, view and click events, keyboard, axe.
const AREA = "00000000-0000-4000-8000-000000000020";
const STATE = "00000000-0000-4000-8000-000000000021";
const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: AREA,
  interests: [],
  home_point: null,
  consents: [],
};
const regions = [
  { id: STATE, parent_id: null, level: "state", code: "kl", name: "Kuala Lumpur", sort_order: 0 },
  { id: AREA, parent_id: STATE, level: "area", code: "cheras", name: "Cheras", sort_order: 0 },
];
const categories = [
  ["futsal", "goal", "orange"],
  ["badminton", "feather", "green"],
  ["board-games", "dices", "violet"],
].map(([code, icon, cover], index) => ({
  id: `00000000-0000-4000-8000-00000000003${index}`,
  code,
  name: code,
  icon,
  cover_color_key: cover,
  is_pilot: true,
  is_outdoor: false,
  is_team_based: false,
  sort_order: index,
}));

function activity(index: number, title: string, category = 0, full = false) {
  return {
    id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`,
    public_slug: `game-${index}`,
    title,
    description: "",
    category_id: categories[category].id,
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: "Mei Ling",
    status: "published",
    starts_at: "2026-12-19T12:00:00Z",
    ends_at: "2026-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    skill_min: 1,
    skill_max: 5,
    fee_minor_units: index % 2 === 0 ? 0 : 1200,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: full ? 8 : 5,
    waitlist_count: full ? 2 : 0,
    cancelled_at: null,
    version: 1,
    venue: {
      id: "00000000-0000-4000-8000-000000000050",
      name: "Cheras community hall",
      address: null,
      area_id: AREA,
      latitude: 3.1,
      longitude: 101.7,
      location_precision: "area",
      maps_url: null,
    },
  };
}

const picks = [
  activity(1, "Friday night futsal"),
  activity(2, "Doubles night, intermediate", 1, true),
  activity(3, "Catan and Splendor evening", 2),
];

async function mockBackend(page: Page) {
  const events: Request[] = [];
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/users/me", (route) => route.fulfill({ json: profile }));
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: regions } }));
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: categories } }),
  );
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [categories[1].id], is_default: true } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [picks[1]], next_cursor: null } }),
  );
  await page.route("**/api/v1/recommendations", (route) =>
    route.fulfill({
      json: {
        recommendation_id: "00000000-0000-4000-8000-000000000060",
        items: picks.map((item, index) => ({
          impression_id: `00000000-0000-4000-8000-00000000007${index}`,
          position: index + 1,
          activity: item,
        })),
      },
    }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/recommendations/events", (route) => {
    events.push(route.request());
    return route.fulfill({ status: 204 });
  });
  return events;
}

type Sent = { events: { impression_id: string; type: string }[] };
const sent = (requests: Request[]) =>
  requests.flatMap((request) => (request.postDataJSON() as Sent).events);

test("For You shows picks and a pinned section, and reports views", async ({ page }) => {
  const events = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const picked = page.getByRole("region", { name: "Picked for you" });
  await expect(picked.getByRole("link")).toHaveCount(3);
  await expect(picked.getByRole("link", { name: /Doubles night/ })).toContainText(
    "Full · Waitlist 2",
  );
  // One card, plus "See all" (T-W2.04).
  const badminton = page.getByRole("region", { name: "Badminton" });
  await expect(badminton.getByRole("link", { name: "See all Badminton" })).toHaveAttribute(
    "href",
    "/explore?cat=badminton",
  );
  await expect(badminton.getByRole("link").filter({ hasNotText: "See all" })).toHaveCount(1);
  await expect(page.getByText("Kuala Lumpur · Cheras")).toBeVisible();

  // Views are sent on the 5 s flush; each request carries the CSRF header.
  await expect.poll(() => sent(events).length, { timeout: 10_000 }).toBe(3);
  expect(sent(events).every((event) => event.type === "view")).toBe(true);
  expect(events[0].headers()["x-csrf-token"]).toBe("e2e");
});

test("phone search and home area are in one row, and cards show their own area", async ({
  page,
}) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const homeArea = page.getByRole("link", { name: /Kuala Lumpur.*Cheras/ });
  await expect(homeArea.getByText("Cheras", { exact: true })).toBeVisible();
  const input = page.getByRole("searchbox", { name: "Search", exact: true });
  await expect(input).toBeVisible();
  const inputBox = (await input.boundingBox())!;
  const areaBox = (await homeArea.boundingBox())!;
  expect(inputBox.x + inputBox.width).toBeLessThan(areaBox.x);
  expect(inputBox.y).toBe(areaBox.y);
  await expect(
    page
      .getByRole("region", { name: "Picked for you" })
      .getByRole("link", { name: /Friday night futsal/ }),
  ).toContainText("Cheras");
});

test("a click on a picked card is sent before the page moves on", async ({ page }) => {
  const events = await mockBackend(page);
  await page.goto("/");
  const card = page.getByRole("region", { name: "Picked for you" }).getByRole("link").first();
  await expect(card).toHaveAttribute("href", "/a/game-1");
  await card.click();
  await expect.poll(() => sent(events).map((event) => event.type)).toContain("click");
  expect(sent(events).find((event) => event.type === "click")?.impression_id).toBe(
    "00000000-0000-4000-8000-000000000070",
  );
});

test("tabs and cards are reachable by keyboard", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const forYou = page.getByRole("tab", { name: "For You" });
  await expect(page.getByRole("region", { name: "Picked for you" }).getByRole("link")).toHaveCount(
    3,
  );
  await forYou.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Nearby" })).toBeFocused();
  await expect(page.getByRole("tab", { name: "Nearby" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/\?tab=nearby$/);
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/\/$/);
  // The For You panel mounts again; tab into it once its cards are back.
  await expect(page.getByRole("link", { name: /Friday night futsal/ })).toBeVisible();
  await page.keyboard.press("Tab"); // into the tab panel
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /Friday night futsal/ })).toBeFocused();
});

for (const [tab, name] of [
  ["nearby", "Nearby"],
  ["thisWeekend", "This weekend"],
  ["free", "Free only"],
] as const) {
  test(`at 375px the ${tab} tab opened from the URL is inside the tab list`, async ({ page }) => {
    await mockBackend(page);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`/?tab=${tab}`);
    const active = page.getByRole("tab", { name, exact: true });
    await expect(active).toHaveAttribute("aria-selected", "true");
    const list = page.getByRole("tablist");
    await expect
      .poll(async () => {
        const [outer, inner] = await Promise.all([list.boundingBox(), active.boundingBox()]);
        if (!outer || !inner) return false;
        return inner.x >= outer.x - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5;
      })
      .toBe(true);
    // Only the list scrolled sideways; the page did not.
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
  });
}

for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`For You has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(
        page.getByRole("region", { name: "Picked for you" }).getByRole("link"),
      ).toHaveCount(3);
      // One card, plus "See all" (T-W2.04).
      const badminton = page.getByRole("region", { name: "Badminton" });
      await expect(badminton.getByRole("link", { name: "See all Badminton" })).toHaveAttribute(
        "href",
        "/explore?cat=badminton",
      );
      await expect(badminton.getByRole("link").filter({ hasNotText: "See all" })).toHaveCount(1);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
    });
  }
}

for (const width of [375, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`For You isolates a failed recommendation request at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      await mockBackend(page);
      await page.route("**/api/v1/recommendations", (route) =>
        route.fulfill({ status: 500, json: { error: { code: "INTERNAL_ERROR", message: "x" } } }),
      );
      await page.route("**/api/v1/users/me/rsvps?*", (route) =>
        route.fulfill({
          json: {
            items: [
              {
                id: "fixture-rsvp",
                activity_id: picks[2].id,
                activity_title: "Upcoming board games",
                activity_starts_at: picks[2].starts_at,
                status: "confirmed",
              },
            ],
            next_cursor: null,
          },
        }),
      );
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const picked = page.getByRole("region", { name: "Picked for you" });
      await expect(picked.getByRole("alert")).toHaveText("Could not load your picks.");
      await expect(picked.getByRole("button", { name: "Retry" })).toBeVisible();
      // One card, plus "See all" (T-W2.04).
      const badminton = page.getByRole("region", { name: "Badminton" });
      await expect(badminton.getByRole("link", { name: "See all Badminton" })).toHaveAttribute(
        "href",
        "/explore?cat=badminton",
      );
      await expect(badminton.getByRole("link").filter({ hasNotText: "See all" })).toHaveCount(1);
      const createPrompt = page.getByRole("heading", { name: "Short a player?" });
      if (width === 1440) {
        await expect(page.getByRole("link", { name: /Upcoming board games/ })).toBeVisible();
        await expect(createPrompt).toBeVisible();
        await expect(
          page.getByRole("link", { name: "Create activity", exact: true }),
        ).toHaveAttribute("href", "/create");
      } else {
        await expect(createPrompt).toBeHidden();
      }
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(result.violations.map((violation) => violation.id)).toEqual([]);
      const screenshots = process.env.T_W207_SCREENSHOTS_DIR;
      if (screenshots) {
        await page.screenshot({
          path: `${screenshots}/for-you-error-${width}-${scheme}.png`,
          fullPage: true,
        });
      }
      await page.getByRole("tab", { name: "Nearby" }).click();
      await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
    });
  }
}
