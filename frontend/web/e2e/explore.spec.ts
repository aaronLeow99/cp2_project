import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";
import { expect, test, type Page, type Request } from "@playwright/test";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { expectBackCloses, expectQuestion, gotoFromOutside } from "./back";

/*
 * Explore (ui-spec 11, D-39) with a mocked backend (page.route). The browser runs in New York and the
 * clock is fixed at Friday 18 Dec 2026, 23:30 in Kuala Lumpur (10:30 on Friday in New York): every
 * day boundary must come from Kuala Lumpur, not the browser.
 */
test.use({ timezoneId: "America/New_York" });
const NOW = new Date("2026-12-18T15:30:00Z");

const SELANGOR = "00000000-0000-4000-8000-000000000021";
const PJ = "00000000-0000-4000-8000-000000000020";
const CHERAS = "00000000-0000-4000-8000-000000000022";
const VIEWER = "00000000-0000-4000-8000-000000000001";
const profile: Profile = {
  id: VIEWER,
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: CHERAS,
  interests: [],
  home_point: null,
  consents: [],
};
const regions = [
  { id: SELANGOR, parent_id: null, level: "state", code: "sgr", name: "Selangor", sort_order: 0 },
  {
    id: PJ,
    parent_id: SELANGOR,
    level: "area",
    code: "pj",
    name: "Petaling Jaya",
    sort_order: 0,
  },
  { id: CHERAS, parent_id: null, level: "area", code: "cheras", name: "Cheras", sort_order: 1 },
];
const category = (n: number, code: string, icon: string) => ({
  id: `00000000-0000-4000-8000-00000000003${n}`,
  code,
  name: code,
  icon,
  is_pilot: n < 3,
  is_outdoor: false,
  asks_level: true,
  sort_order: n,
});
const categories = [
  category(0, "fitness-wellness", "dumbbell"),
  category(1, "sports", "trophy"),
  category(2, "tabletop-games", "dice"),
  category(3, "video-games", "gamepad"),
];
const id = (code: string) => categories.find((item) => item.code === code)?.id ?? "";

function activity(n: number, title: string, code: string, overrides: object = {}) {
  return {
    id: `00000000-0000-4000-8000-00000000010${n}`,
    public_slug: `Game${n}abcde`,
    title,
    description: "Bring water.",
    category_id: id(code),
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: "Mei Ling",
    status: "published",
    starts_at: "2026-12-19T12:00:00Z",
    ends_at: "2026-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    level: "all_levels",
    fee_minor_units: n % 2 ? 1200 : 0,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: 3,
    waitlist_count: 0,
    cancelled_at: null,
    version: 1,
    viewer: { role: "visitor", actions: ["join"], join_blocked: null, rsvp: null },
    venue: {
      id: "00000000-0000-4000-8000-000000000050",
      name: "SS3 community hall courts",
      address: null,
      area_id: PJ,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: "area",
      maps_url: null,
    },
    ...overrides,
  };
}
const ACTIVITIES = [
  // The server's viewer (T-W3.02) gives the Joined and Hosting tags.
  activity(1, "Doubles night, intermediate", "sports", {
    level: "intermediate",
    viewer: { role: "member", actions: ["leave"], join_blocked: null, rsvp: null },
  }),
  activity(2, "Sunday social badminton", "sports", {
    organiser_id: VIEWER,
    viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: null },
  }),
  activity(3, "Friday night futsal", "fitness-wellness"),
  activity(4, "Catan and Avalon", "tabletop-games"),
];

/** What the server would answer, for the filters these tests use. */
function matching(query: URLSearchParams) {
  const [category, level, price, term] = ["category_id", "level", "price", "q"].map((key) =>
    query.get(key),
  );
  const most = query.get("max_fee_minor_units");
  return ACTIVITIES.filter(
    (item) =>
      (!category || item.category_id === category) &&
      (!level || item.level === level) &&
      (!price || (price === "free") === (item.fee_minor_units === 0)) &&
      (!most || item.fee_minor_units <= Number(most)) &&
      (!term || item.title.toLowerCase().includes(term.toLowerCase())),
  );
}

type Backend = { lists: URLSearchParams[]; saves: unknown[]; recommendations: Request[] };

const initialSelection = () => ({
  interests: categories.map(({ id }) => ({ category_id: id })),
  pins: [id("fitness-wellness"), id("sports"), id("tabletop-games")],
});
type Selection = ReturnType<typeof initialSelection>;

async function mockBackend(
  page: Page,
  state = { selection: initialSelection(), fail: false },
  locale = "en",
): Promise<Backend> {
  const calls: Backend = { lists: [], saves: [], recommendations: [] };
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/recommendations")) calls.recommendations.push(request);
  });
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/users/me", (route) =>
    route.fulfill({ json: { ...profile, interests: state.selection.interests } }),
  );
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale, theme: "system", browse_region_id: PJ } }),
  );
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: regions } }));
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: categories } }),
  );
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: state.selection.pins, is_default: false } }),
  );
  await page.route("**/api/v1/users/me/categories", (route) => {
    const selection = route.request().postDataJSON() as Selection;
    calls.saves.push(selection);
    if (state.fail)
      return route.fulfill({
        status: 422,
        json: { error: { code: "VALIDATION_FAILED", message: "Could not save" } },
      });
    state.selection = selection;
    return route.fulfill({ json: selection });
  });
  await page.route("**/api/v1/users/me/rsvps?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const items = query.has("activity_id")
      ? []
      : [
          {
            id: "00000000-0000-4000-8000-000000000201",
            activity_id: ACTIVITIES[0].id,
            status: "confirmed",
            version: 1,
            queued_at: "2026-12-01T00:00:00Z",
            offer_expires_at: null,
            activity_title: ACTIVITIES[0].title,
            activity_starts_at: ACTIVITIES[0].starts_at,
          },
        ];
    return route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.route("**/api/v1/activities?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    calls.lists.push(query);
    const items = matching(query);
    return route.fulfill({ json: { items, next_cursor: null, total_count: items.length } });
  });
  await page.route("**/api/v1/activities/home-sections*", (route) =>
    route.fulfill({
      json: {
        sections: categories.map(({ id: category_id }) => ({
          category_id,
          items: ACTIVITIES.filter((item) => item.category_id === category_id),
        })),
      },
    }),
  );
  await page.route("**/api/v1/activities/Game*", (route) => {
    const slug = new URL(route.request().url()).pathname.split("/").pop();
    const found = ACTIVITIES.find((item) => item.public_slug === slug);
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } });
  });
  await page.route("**/api/v1/recommendations?*", (route) =>
    route.fulfill({
      json: { recommendation_id: "00000000-0000-4000-8000-000000000060", items: [] },
    }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  return calls;
}

const heading = (page: Page) => page.getByRole("heading", { level: 1, name: "Explore" });
const tabs = (page: Page) => page.getByRole("tablist", { name: "Activity types" }).getByRole("tab");
const field = (page: Page) => page.getByRole("searchbox", { name: "Search" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Filters" });
const pill = (page: Page, name: string) =>
  page.getByRole("button", { name: `Remove filter: ${name}`, exact: true });
/** "4 activities": how many there are in all. */
const count = (page: Page, text: string) =>
  page.getByRole("tabpanel").getByRole("status").filter({ hasText: text });
const cards = (page: Page) => page.getByRole("tabpanel").locator('a[href^="/a/"]');

test(
  "W2 exit: Sports in the browse region this weekend, open one, back and reload keep the filters",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const calls = await mockBackend(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/explore");
    await expect(heading(page)).toBeVisible();
    // The browse region is a setting (ADR 0027): the page names it and has no control for it.
    await expect(page.getByText("Activities in Petaling Jaya, Selangor")).toBeVisible();
    await expect(count(page, "4 activities")).toBeVisible();

    await page.getByRole("tab", { name: "Sports" }).click();
    await page.getByRole("button", { name: "Filters" }).click();
    await sheet(page).getByRole("switch", { name: "This weekend" }).click();
    // It has applied already; the button says what it closes on.
    await sheet(page).getByRole("button", { name: "Show 2 activities" }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Filters (1 selected)" })).toBeFocused();
    await page.getByRole("button", { name: "Date" }).click();
    await page.getByRole("button", { name: "Next 7 days" }).click();
    const filtered = "/explore?cat=sports&weekend=1&from=2026-12-18&to=2026-12-24";
    await expect(page).toHaveURL(filtered);
    await expect
      .poll(() => Object.fromEntries(calls.lists.at(-1) ?? []))
      .toEqual({
        browse: "true",
        limit: "20",
        category_id: id("sports"),
        weekend: "true",
        // Friday 00:00 to the next Friday 00:00 in Kuala Lumpur.
        from_at: "2026-12-17T16:00:00.000Z",
        until_at: "2026-12-24T16:00:00.000Z",
      });
    // Joined and hosted cards are tagged; no other participant is shown.
    const joined = page.getByRole("link", { name: /Doubles night/ });
    await expect(joined).toContainText("Joined");
    await expect(page.getByRole("link", { name: /Sunday social badminton/ })).toContainText(
      "Hosting",
    );

    const kept = async () => {
      await expect(page).toHaveURL(filtered);
      await expect(page.getByRole("tab", { name: "Sports" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      for (const name of ["Sports", "Next 7 days", "This weekend"])
        await expect(pill(page, name)).toBeVisible();
    };
    await joined.click();
    await expect(page.getByRole("dialog", { name: /Doubles night/ })).toBeVisible();
    await page.goBack();
    await kept();
    await page.reload();
    await kept();
    // Explore is a browse list: nothing is sent to the recommender.
    expect(calls.recommendations).toEqual([]);
  },
);

test("search runs while typing, and Enter and Clear act at once", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/explore?price=paid");
  await expect(count(page, "2 activities")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(field(page)).toBeFocused();

  await field(page).press("d");
  await expect(page.getByText("Type at least 2 characters.")).toBeVisible();
  await field(page).pressSequentially("oubles", { delay: 20 });
  await expect(page).toHaveURL("/explore?price=paid&q=doubles");
  await expect(count(page, "1 activity")).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  // One request for the word, not one per letter.
  const terms = () => calls.lists.flatMap((query) => query.get("q") ?? []);
  expect(terms()).toEqual(["doubles"]);
  await expect(field(page)).toBeFocused();

  await field(page).fill("  futsal ");
  await field(page).press("Enter");
  await expect(page).toHaveURL("/explore?price=paid&q=futsal");
  await expect(field(page)).toHaveValue("  futsal ");
  await expect(page.getByRole("link", { name: /Friday night futsal/ })).toBeVisible();

  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(page).toHaveURL("/explore?price=paid");
  await expect(field(page)).toBeFocused();
  await expect(count(page, "2 activities")).toBeVisible();
});

test("category, date and level work with the keyboard alone, and a pill removes each", async ({
  page,
}) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/explore");
  await expect(count(page, "4 activities")).toBeVisible();

  const category = page.getByRole("button", { name: "Category", exact: true });
  await category.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "All categories" })).toBeFocused();
  await expect(page.getByRole("menuitemradio")).toHaveText([
    "All categories",
    "Fitness & Wellness",
    "Sports",
    "Tabletop Games",
    "Video Games",
  ]);
  for (const name of ["Fitness & Wellness", "Sports"]) {
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitemradio", { name })).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/explore?cat=sports");
  await expect(page.getByRole("button", { name: "Category: Sports" })).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Date" })).toBeFocused();
  await page.keyboard.press("Enter");
  const dates = page.getByRole("dialog", { name: "Date" });
  await dates.getByRole("button", { name: "Tomorrow" }).focus();
  await page.keyboard.press("Enter");
  await expect(dates).toBeHidden();
  await expect(page).toHaveURL("/explore?cat=sports&from=2026-12-19&to=2026-12-19");
  await expect(page.getByRole("button", { name: "Date: Tomorrow" })).toBeFocused();

  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.getByRole("menuitemradio", { name: "Intermediate" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Level: Intermediate" })).toBeFocused();
  await expect(count(page, "1 activity")).toBeVisible();

  // Removing one moves the focus to the next, and after the last to Filters.
  await pill(page, "Tomorrow").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/explore?cat=sports&level=intermediate");
  await expect(pill(page, "Intermediate")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Clear all" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/explore");
  await expect(page.getByRole("button", { name: "Filters" })).toBeFocused();
  await expect(count(page, "4 activities")).toBeVisible();
});

test("every choice in Filters applies at once and is counted", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/explore");
  await page.getByRole("button", { name: "Filters" }).click();
  const choose = (group: string, name: string) =>
    sheet(page).getByRole("group", { name: group }).getByRole("button", { name }).click();
  await choose("Time of day", "Evening");
  await choose("Price", "Up to RM 10");
  await choose("Seats left", "2 or more");
  await choose("Sort by", "Most seats left");
  await expect(page).toHaveURL(
    "/explore?open=filters&time=evening&max=1000&seats=2&sort=seats_desc",
  );
  await expect
    .poll(() => Object.fromEntries(calls.lists.at(-1) ?? []))
    .toMatchObject({
      time_of_day: "evening",
      max_fee_minor_units: "1000",
      min_seats_left: "2",
      sort: "seats_desc",
    });
  // The count stays on the screen while the choices scroll.
  await expect(sheet(page).getByRole("button", { name: "Show 2 activities" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Filters (3 selected)" })).toBeFocused();
});

test("with no result it says which filter to remove", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/explore?cat=sports&level=advanced&price=paid");
  await expect(page.getByText("No activities match these filters.")).toBeVisible();
  const advice = page.getByRole("list", { name: "Filters to remove" }).getByRole("button");
  // Without the category or the price there is still nothing, so they are not suggested.
  await expect(advice).toHaveText(["Remove “Advanced” to see 1 activity"]);
  await advice.click();
  await expect(page).toHaveURL("/explore?cat=sports&price=paid");
  await expect(cards(page)).toHaveCount(1);

  await page.goto("/explore?cat=tabletop-games&level=advanced&q=doubles");
  await expect(page.getByText(/Removing one filter is not enough/)).toBeVisible();
  await page.getByRole("tabpanel").getByRole("button", { name: "Clear all" }).last().click();
  await expect(page).toHaveURL("/explore");
  await expect(field(page)).toHaveValue("");
  await expect(cards(page)).toHaveCount(4);
});

for (const width of [375, 1440]) {
  test(`at ${width}px Back returns to the same place in a list with more loaded`, async ({
    page,
  }) => {
    await mockBackend(page);
    const all = Array.from({ length: 34 }, (_, index) => ({
      ...ACTIVITIES[index % 4],
      id: `00000000-0000-4000-8000-0000000004${String(index).padStart(2, "0")}`,
      public_slug: `Long${String(index).padStart(6, "0")}`,
      title: `Plan ${index}`,
    }));
    await page.route("**/api/v1/activities?*", (route) => {
      const more = new URL(route.request().url()).searchParams.has("cursor");
      return route.fulfill({
        json: {
          items: more ? all.slice(20) : all.slice(0, 20),
          next_cursor: more ? null : "more",
          total_count: all.length,
        },
      });
    });
    await page.route("**/api/v1/activities/Long*", (route) => route.fulfill({ json: all[30] }));
    await page.setViewportSize({ width, height: 812 });
    await page.goto("/explore?price=paid");
    await expect(count(page, "34 activities")).toBeVisible();
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(cards(page)).toHaveCount(34);
    await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
    await page.getByRole("link", { name: /Plan 30\b/ }).scrollIntoViewIfNeeded();
    const height = () => page.evaluate(() => Math.round(document.documentElement.scrollTop));
    const before = await height();
    expect(before).toBeGreaterThan(300);

    await page.getByRole("link", { name: /Plan 30\b/ }).click();
    await expect(page.getByRole("dialog", { name: "Plan 30" })).toBeVisible();
    // On from the panel to the full page, so the list itself is gone.
    await page.getByRole("dialog").getByRole("link", { name: "View details" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Plan 30" })).toBeVisible();
    await expect(heading(page)).toHaveCount(0);
    while (!page.url().endsWith("/explore?price=paid")) await page.goBack();
    await expect(cards(page)).toHaveCount(34);
    await expect.poll(async () => Math.abs((await height()) - before)).toBeLessThanOrEqual(2);
    // The place in the list matters now, not the search field.
    await expect(field(page)).not.toBeFocused();
  });
}

test("a link to the old search page opens Explore, and Back leaves in one step", async ({
  page,
}) => {
  const calls = await mockBackend(page);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Sports" })).toBeVisible();
  await page.goto(`/search?q=doubles&area=${PJ}`);
  await expect(page).toHaveURL("/explore?q=doubles");
  await expect(field(page)).toHaveValue("doubles");
  await expect(cards(page)).toHaveCount(1);
  expect(calls.lists.at(-1)?.has("area_id")).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("pins are reordered with the keyboard and saved", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/explore");
  await expect(tabs(page)).toHaveText(["All", "Fitness & Wellness", "Sports", "Tabletop Games"]);

  const plus = page.getByRole("button", { name: "Edit pinned activity types" });
  await plus.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Pinned activity types" });
  await expect(dialog).toBeVisible();
  const up = dialog.getByRole("button", { name: "Move Tabletop Games up" });
  await up.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(up).toBeFocused();
  await expect(dialog.getByRole("status")).toHaveText("Tabletop Games is now number 1 of 3.");
  await dialog.getByRole("checkbox", { name: "Pin Fitness & Wellness" }).focus();
  await page.keyboard.press("Space");
  await dialog.getByRole("checkbox", { name: "Pin Video Games" }).focus();
  await page.keyboard.press("Space");
  await dialog.getByRole("button", { name: "Save" }).focus();
  await page.keyboard.press("Enter");

  await expect(dialog).toBeHidden();
  await expect(plus).toBeFocused();
  await expect(tabs(page)).toHaveText(["All", "Tabletop Games", "Sports", "Video Games"]);
  expect(calls.saves).toEqual([
    {
      interests: initialSelection().interests,
      pins: [id("tabletop-games"), id("sports"), id("video-games")],
    },
  ]);
});

test("two tabs saving different edits both refresh to the final complete selection", async ({
  page,
  context,
}) => {
  const state = { selection: initialSelection(), fail: false };
  const other = await context.newPage();
  const [firstCalls, secondCalls] = await Promise.all([
    mockBackend(page, state),
    mockBackend(other, state),
  ]);
  await Promise.all([page.goto("/explore"), other.goto("/explore")]);
  const first = page.getByRole("dialog");
  const second = other.getByRole("dialog");
  for (const tab of [page, other]) {
    await tab.getByRole("button", { name: "Edit pinned activity types" }).click();
  }
  await first.getByRole("checkbox", { name: "Pin Fitness & Wellness" }).uncheck();
  await first.getByRole("checkbox", { name: "Pin Video Games" }).check();
  await second.getByRole("checkbox", { name: "Pin Tabletop Games" }).uncheck();
  const saveButton = (dialog: typeof first) => dialog.getByRole("button", { name: "Save" });
  await Promise.all([saveButton(first).click(), saveButton(second).click()]);
  await Promise.all([expect(first).toBeHidden(), expect(second).toBeHidden()]);
  expect(firstCalls.saves).toHaveLength(1);
  expect(secondCalls.saves).toHaveLength(1);
  expect([firstCalls.saves[0], secondCalls.saves[0]]).toContainEqual(state.selection);
  const names: Record<string, string> = {
    "fitness-wellness": "Fitness & Wellness",
    sports: "Sports",
    "tabletop-games": "Tabletop Games",
    "video-games": "Video Games",
  };
  const pinned = state.selection.pins.map(
    (pin) => names[categories.find((item) => item.id === pin)?.code ?? ""],
  );
  for (const tab of [page, other]) await expect(tabs(tab)).toHaveText(["All", ...pinned]);
  for (const tab of [page, other]) {
    await tab.getByRole("button", { name: "Edit pinned activity types" }).click();
    // Both tabs reopen on the saved pins.
    for (const [name, code] of [
      ["Fitness & Wellness", "fitness-wellness"],
      ["Tabletop Games", "tabletop-games"],
      ["Video Games", "video-games"],
    ]) {
      const pin = tab.getByRole("dialog").getByRole("checkbox", { name: `Pin ${name}` });
      if (state.selection.pins.includes(id(code))) await expect(pin).toBeChecked();
      else await expect(pin).not.toBeChecked();
    }
  }
});

for (const width of [375, 768, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`category editor states at ${width}px in ${theme}`, async ({ page }) => {
      const state = { selection: initialSelection(), fail: false };
      await mockBackend(page, state);
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      const screenshot = async (name: string) => {
        if (process.env.CATEGORY_SCREENSHOTS) {
          await page.screenshot({
            path: join(process.env.CATEGORY_SCREENSHOTS, `${width}-${theme}-${name}.png`),
            animations: "disabled",
          });
        }
      };
      const open = async () =>
        page.getByRole("button", { name: "Edit pinned activity types" }).click();
      await page.goto("/explore");
      await open();
      const dialog = page.getByRole("dialog", { name: "Pinned activity types" });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Remove interest in Fitness & Wellness" }),
      ).toBeVisible();
      await screenshot("open");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();

      state.selection.interests = state.selection.interests.filter(
        ({ category_id }) => category_id !== id("fitness-wellness"),
      );
      state.fail = true;
      await page.reload();
      await open();
      const addFitness = dialog.getByRole("button", {
        name: "Add interest in Fitness & Wellness",
      });
      await expect(addFitness).toBeVisible();
      await screenshot("not-an-interest");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "Could not save your pinned activity types.",
      );
      await expect(addFitness).toBeVisible();
      await screenshot("error");
      await waitForFiniteAnimations(page);
      const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
      expect(violations).toEqual([]);
    });
  }
}

test("See all on Home opens Explore on that category", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page
    .getByRole("region", { name: "Sports" })
    .getByRole("link", { name: "See all Sports" })
    .click();
  await expect(page).toHaveURL("/explore?cat=sports");
  await expect(page.getByRole("tab", { name: "Sports" })).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Explore" }),
  ).toHaveAttribute("aria-current", "page");
});

test("an unknown category and an old area in a link leave the URL", async ({ page }) => {
  await mockBackend(page);
  await page.goto(`/explore?cat=curling&area=${CHERAS}&price=free`);
  await expect(page).toHaveURL("/explore?price=free");
  await expect(page.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
});

test("at 375 px the first card is on the first screen", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/explore");
  await expect(cards(page).first()).toBeVisible();
  const card = (await cards(page).first().boundingBox())!;
  const bar = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
  test.info().annotations.push({
    type: "first card at 375 px",
    description: `card ${card.y} to ${card.y + card.height}px, bar from ${bar.y}px`,
  });
  // Its picture and its title are above the bottom bar.
  const title = (await cards(page).first().getByRole("heading").boundingBox())!;
  expect(title.y + title.height).toBeLessThanOrEqual(bar.y);
});

for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Explore has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      // Days that match no preset show as a range. (page.clock makes date-fns format in the
      // browser zone, so the exact days are checked in the unit tests.)
      await page.goto("/explore?cat=video-games&max=2000&from=2026-12-21&to=2026-12-23");
      await expect(page.getByRole("tab", { name: "Video Games" })).toBeVisible();
      const check = async () => {
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
      };
      // No result with its advice, then a list with cards.
      await expect(page.getByRole("list", { name: "Filters to remove" })).toBeVisible();
      await expect(pill(page, "Up to RM 20")).toBeVisible();
      await check();
      await page.getByRole("tab", { name: "All" }).click();
      await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
      await check();
      // Nothing on the page is wider than the window, and the field is one control high.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      expect((await page.getByRole("search").boundingBox())?.height).toBeLessThanOrEqual(48);

      for (const [name, open] of [
        [/^Category/, () => page.getByRole("menu")],
        [/^Date/, () => page.getByRole("dialog", { name: "Date" })],
        [/^Filters/, () => sheet(page)],
        ["Edit pinned activity types", () => page.getByRole("dialog")],
      ] as const) {
        await page.getByRole("button", { name }).click();
        await expect(open()).toBeVisible();
        await check();
        // A menu keeps clear of the window's edge; the sheet and the dialog may fill the width.
        if (typeof name !== "string" && !name.test("Filters")) {
          const box = (await open().boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(12);
          expect(box.x + box.width).toBeLessThanOrEqual(width - 12);
        }
        await page.keyboard.press("Escape");
        await expect(open()).toBeHidden();
      }
    });
  }
}

for (const [locale, filters] of [
  ["zh-CN", "筛选"],
  ["ms", "Penapis"],
]) {
  test(`nothing is cut or wider than a phone in ${locale}`, async ({ page }) => {
    await mockBackend(page, undefined, locale);
    await page.setViewportSize({ width: 375, height: 812 });
    /** The buttons, links and headings whose text does not fit in them. */
    const cut = () =>
      page.evaluate(() => [
        ...[...document.querySelectorAll<HTMLElement>("main button, main h2, [role=dialog] button")]
          .filter((element) => {
            // The text itself: the light of the main button reaches past its edge on purpose.
            const text = document.createRange();
            text.selectNodeContents(element);
            const [inner, outer] = [text.getBoundingClientRect(), element.getBoundingClientRect()];
            return inner.right > outer.right + 1 || inner.left < outer.left - 1;
          })
          .map((element) => element.textContent),
        ...(document.documentElement.scrollWidth > window.innerWidth ? ["the page"] : []),
      ]);
    await page.goto("/");
    await expect(page.getByRole("main").getByRole("heading", { level: 2 }).nth(1)).toBeVisible();
    await waitForFiniteAnimations(page);
    expect(await cut()).toEqual([]);
    await page.goto("/explore?cat=sports&level=advanced&weekend=1&time=evening&max=2000&seats=2");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("[data-pill]")).toHaveCount(6);
    await waitForFiniteAnimations(page);
    expect(await cut()).toEqual([]);
    await page.getByRole("button", { name: new RegExp(`^${filters}`) }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await waitForFiniteAnimations(page);
    expect(await cut()).toEqual([]);
  });
}

for (const [locale, hosting, joined] of [
  ["en", "Hosting", "Joined"],
  ["zh-CN", "我主办", "已加入"],
  ["ms", "Anjuran anda", "Anda sertai"],
] as const) {
  for (const width of [375, 1440]) {
    test(`Hosting and Joined never lie on the picture at ${width}px in ${locale}`, async ({
      page,
    }) => {
      await mockBackend(page, undefined, locale);
      const [member, host] = ACTIVITIES;
      // The longest category name too, where the tag has the least room beside it.
      const long = { ...host, category_id: ACTIVITIES[2].category_id, title: "Long run" };
      const items = [member, host, { ...long, id: VIEWER, public_slug: "Game9abcde" }];
      await page.route("**/api/v1/activities?*", (route) =>
        route.fulfill({ json: { items, next_cursor: null, total_count: items.length } }),
      );
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/explore");
      for (const [title, tag] of [
        ["Doubles night", joined],
        ["Sunday social badminton", hosting],
        ["Long run", hosting],
      ] as const) {
        const card = page.getByRole("link", { name: new RegExp(title) });
        const picture = card.locator("[data-placeholder]");
        await expect(picture).toBeVisible();
        await waitForFiniteAnimations(page);
        const [edge, art, icon, label] = await Promise.all(
          [
            card,
            picture,
            picture.locator("svg[data-icon]"),
            card.getByText(tag, { exact: true }),
          ].map(async (part) => (await part.boundingBox())!),
        );
        // Under the picture, whose category icon has another place for every activity.
        expect(icon.y + icon.height, title).toBeLessThanOrEqual(art.y + art.height);
        expect(label.y, title).toBeGreaterThanOrEqual(art.y + art.height);
        expect(label.x, title).toBeGreaterThanOrEqual(edge.x);
        expect(label.x + label.width, title).toBeLessThanOrEqual(edge.x + edge.width);
      }
      const shots = process.env.HOST_WARNING_SCREENSHOTS;
      if (shots && locale === "en") {
        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.screenshot({
            path: join(shots, `${width}-${scheme}-explore-tags.png`),
            animations: "disabled",
          });
        }
      }
    });
  }
}

test("Back closes Filters and keeps the filters; a reload opens it again", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoFromOutside(page, "/explore");
  const open = () => page.getByRole("button", { name: /^Filters/ }).click();
  await expectBackCloses(page, { dialog: sheet(page), open, param: "open=filters" });

  await gotoFromOutside(page, "/explore");
  await open();
  const evening = sheet(page)
    .getByRole("group", { name: "Time of day" })
    .getByRole("button", { name: "Evening" });
  await evening.click();
  // At once: the choice may not be drawn yet, and it must not be lost.
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL("/explore?time=evening");
  await expect(page.getByRole("button", { name: "Filters (1 selected)" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/before-the-app");
});

test("Back closes the pinned types, and asks before unsaved changes are lost", async ({ page }) => {
  const calls = await mockBackend(page);
  await gotoFromOutside(page, "/explore");
  const dialog = page.getByRole("dialog", { name: "Pinned activity types" });
  const open = () => page.getByRole("button", { name: "Edit pinned activity types" }).click();
  await expectBackCloses(page, { dialog, open, param: "edit=categories" });

  await gotoFromOutside(page, "/explore");
  const pin = dialog.getByRole("checkbox", { name: "Pin Video Games" });
  await expectQuestion(page, {
    dialog,
    open,
    change: async () => {
      await dialog.getByRole("checkbox", { name: "Pin Sports" }).click();
      await pin.click();
    },
    kept: () => expect(pin).toBeChecked(),
    cancel: dialog.getByRole("button", { name: "Cancel" }),
  });
  expect(calls.saves).toEqual([]);
});
