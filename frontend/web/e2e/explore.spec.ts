import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";
import { expect, test, type Page, type Request } from "@playwright/test";
import type { Profile } from "../src/lib/api";

/*
 * Explore (T-W2.04) with a mocked backend (page.route). The browser runs in New York and the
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
    skill_min: null,
    skill_max: null,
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
    viewer: { role: "member", actions: ["leave"], join_blocked: null, rsvp: null },
  }),
  activity(2, "Sunday social badminton", "sports", {
    organiser_id: VIEWER,
    viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: null },
  }),
  activity(3, "Friday night futsal", "fitness-wellness"),
  activity(4, "Catan and Avalon", "tabletop-games"),
];

type Backend = { lists: URLSearchParams[]; saves: unknown[]; recommendations: Request[] };

const initialSelection = () => ({
  interests: categories.map(({ id }) => ({ category_id: id, self_skill: 3 })),
  pins: [id("fitness-wellness"), id("sports"), id("tabletop-games")],
});
type Selection = ReturnType<typeof initialSelection>;

async function mockBackend(
  page: Page,
  state = { selection: initialSelection(), fail: false },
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
    const wanted = query.get("category_id");
    const items = ACTIVITIES.filter((item) => !wanted || item.category_id === wanted);
    return route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.route("**/api/v1/activities/Game*", (route) => {
    const slug = new URL(route.request().url()).pathname.split("/").pop();
    const found = ACTIVITIES.find((item) => item.public_slug === slug);
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } });
  });
  await page.route("**/api/v1/recommendations", (route) =>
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

test(
  "W2 exit: Sports in Petaling Jaya this weekend, open one, back and reload keep the filters",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const calls = await mockBackend(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/explore");
    await expect(heading(page)).toBeVisible();
    // Petaling Jaya through the area picker (T-W2.05): state first, then area.
    await page.getByRole("button", { name: "Area: Cheras" }).click();
    const picker = page.getByRole("dialog", { name: "Choose an area" });
    await picker.getByRole("button", { name: "Selangor" }).click();
    await picker.getByRole("button", { name: "Petaling Jaya" }).click();
    await expect(picker).toBeHidden();
    // On phone the chip shows only the area name.
    await expect(page.getByRole("button", { name: "Area: Selangor · Petaling Jaya" })).toHaveText(
      "Petaling Jaya",
      { useInnerText: true },
    );

    await page.getByRole("tab", { name: "Sports" }).click();
    // Below 768 px the day filter is in the Filters sheet.
    const filters = page.getByRole("button", { name: "Filters" });
    await filters.click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await sheet.getByRole("button", { name: "This weekend" }).click();
    await sheet.getByRole("button", { name: "Apply" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("button", { name: "Filters (1 selected)" })).toBeFocused();
    const filtered = `/explore?area=${PJ}&cat=sports&from=2026-12-19&to=2026-12-20`;
    await expect(page).toHaveURL(filtered);
    await expect
      .poll(() => Object.fromEntries(calls.lists.at(-1) ?? []))
      .toMatchObject({
        area_id: PJ,
        category_id: id("sports"),
        // Saturday 00:00 to Monday 00:00 in Kuala Lumpur.
        from_at: "2026-12-18T16:00:00.000Z",
        until_at: "2026-12-20T16:00:00.000Z",
      });
    // Joined and hosted cards are tagged; no other participant is shown.
    await expect(page.getByRole("link", { name: /Doubles night/ })).toContainText("Joined");
    await expect(page.getByRole("link", { name: /Sunday social badminton/ })).toContainText(
      "Hosting",
    );

    await page.getByRole("link", { name: /Doubles night/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Doubles night/ })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(filtered);
    await expect(page.getByRole("tab", { name: "Sports" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.reload();
    await expect(page).toHaveURL(filtered);
    await expect(page.getByRole("tab", { name: "Sports" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.getByRole("button", { name: "Filters (1 selected)" }).click();
    await expect(sheet.getByRole("button", { name: "This weekend" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Explore is a browse list: nothing is sent to the recommender.
    expect(calls.recommendations).toEqual([]);
  },
);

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
  await Promise.all([page.goto("/explore"), other.goto("/")]);
  const first = page.getByRole("dialog");
  const second = other.getByRole("dialog");
  for (const tab of [page, other]) {
    await tab.getByRole("button", { name: "Edit pinned activity types" }).click();
  }
  await first.getByRole("checkbox", { name: "Pin Fitness & Wellness" }).uncheck();
  await first.getByRole("checkbox", { name: "Pin Video Games" }).check();
  await first.getByRole("combobox", { name: "Level for Video Games" }).selectOption("5");
  await second.getByRole("checkbox", { name: "Pin Tabletop Games" }).uncheck();
  await second.getByRole("combobox", { name: "Level for Fitness & Wellness" }).selectOption("2");
  const saveButton = (dialog: typeof first) => dialog.getByRole("button", { name: "Save" });
  await Promise.all([saveButton(first).click(), saveButton(second).click()]);
  await Promise.all([expect(first).toBeHidden(), expect(second).toBeHidden()]);
  expect(firstCalls.saves).toHaveLength(1);
  expect(secondCalls.saves).toHaveLength(1);
  expect([firstCalls.saves[0], secondCalls.saves[0]]).toContainEqual(state.selection);
  await expect.poll(() => secondCalls.recommendations.length).toBeGreaterThan(1);
  if (state.selection.pins.includes(id("video-games"))) {
    await expect(tabs(page)).toHaveText(["All", "Sports", "Tabletop Games", "Video Games"]);
    await expect(other.getByRole("region", { name: "Video Games" })).toBeVisible();
    await expect(other.getByRole("region", { name: "Fitness & Wellness" })).toHaveCount(0);
  } else {
    await expect(tabs(page)).toHaveText(["All", "Fitness & Wellness", "Sports"]);
    await expect(other.getByRole("region", { name: "Fitness & Wellness" })).toBeVisible();
    await expect(other.getByRole("region", { name: "Tabletop Games" })).toHaveCount(0);
  }
  for (const tab of [page, other]) {
    await tab.getByRole("button", { name: "Edit pinned activity types" }).click();
    for (const [name, code] of [
      ["Fitness & Wellness", "fitness-wellness"],
      ["Video Games", "video-games"],
    ]) {
      const level = state.selection.interests.find(
        (item) => item.category_id === id(code),
      )!.self_skill;
      await expect(tab.getByRole("combobox", { name: `Level for ${name}` })).toHaveValue(
        String(level),
      );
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
        dialog.getByRole("combobox", { name: "Level for Fitness & Wellness" }),
      ).toHaveValue("3");
      await screenshot("open");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();

      state.selection.interests = state.selection.interests.filter(
        ({ category_id }) => category_id !== id("fitness-wellness"),
      );
      state.fail = true;
      await page.reload();
      await open();
      const fitnessLevel = dialog.getByRole("combobox", { name: "Level for Fitness & Wellness" });
      await expect(fitnessLevel).toHaveValue("");
      await expect(fitnessLevel.locator("option:checked")).toHaveText("Needs a level");
      await screenshot("needs-level");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "Could not save your pinned activity types.",
      );
      await expect(fitnessLevel).toHaveValue("");
      await screenshot("error");
      const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
      expect(violations).toEqual([]);
    });
  }
}

test("See all on For You opens Explore on that category", async ({ page }) => {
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

test("the area picker works with the keyboard alone", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/explore");
  const chip = page.getByRole("button", { name: "Area: Cheras" });
  await chip.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Choose an area" });
  await expect(picker.getByRole("button", { name: "All areas" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(picker.getByRole("button", { name: "Selangor" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(picker.getByRole("button", { name: "All of Selangor" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(picker).toBeHidden();
  await expect(page).toHaveURL(`/explore?area=${PJ}`);
  await expect(page.getByRole("button", { name: "Area: Selangor · Petaling Jaya" })).toBeFocused();
  await expect.poll(() => calls.lists.at(-1)?.get("area_id")).toBe(PJ);
});

test("an unknown category in a link falls back to All and leaves the URL", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/explore?cat=curling&price=free");
  await expect(page).toHaveURL("/explore?price=free");
  await expect(page.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
});

test("at 375 px the first Explore card starts within 60 px of the first For You card", async ({
  page,
}) => {
  await mockBackend(page);
  // For You with picks, its usual state (with none, an empty box comes first).
  await page.route("**/api/v1/recommendations", (route) =>
    route.fulfill({
      json: {
        recommendation_id: "00000000-0000-4000-8000-000000000060",
        items: ACTIVITIES.slice(0, 2).map((activity, index) => ({
          impression_id: `00000000-0000-4000-8000-00000000007${index}`,
          position: index + 1,
          activity,
        })),
      },
    }),
  );
  await page.setViewportSize({ width: 375, height: 812 });
  const firstCard = page.getByRole("main").locator('a[href^="/a/"]').first();
  await page.goto("/");
  await expect(firstCard).toBeVisible();
  const forYou = (await firstCard.boundingBox())!.y;
  await page.goto("/explore");
  await expect(firstCard).toBeVisible();
  const explore = (await firstCard.boundingBox())!.y;
  test.info().annotations.push({
    type: "first card top at 375 px",
    description: `For You ${forYou}px, Explore ${explore}px`,
  });
  expect(Math.abs(explore - forYou)).toBeLessThanOrEqual(60);
});

for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Explore has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      // Days that match no preset show as custom dates. (page.clock makes date-fns format in the
      // browser zone, so the exact days are checked in the unit tests.)
      await page.goto(
        `/explore?area=${PJ}&cat=video-games&price=paid&from=2026-12-21&to=2026-12-23`,
      );
      await expect(page.getByRole("tab", { name: "Video Games" })).toBeVisible();
      const check = async () => {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
      };
      // The empty state, then a list with cards.
      await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible();
      if (width >= 768) await expect(page.getByText(/^Custom dates: /)).toBeVisible();
      await check();
      await page.getByRole("tab", { name: "All" }).click();
      await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
      await check();
      // Nothing on the page is wider than the window.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );

      await page.getByRole("button", { name: "Edit pinned activity types" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await check();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();

      // The area picker, on the areas of Selangor.
      await page.getByRole("button", { name: /^Area: / }).click();
      await expect(page.getByRole("dialog", { name: "Choose an area" })).toBeVisible();
      await expect(page.getByRole("button", { name: "All of Selangor" })).toBeVisible();
      await check();

      // Below 768 px, the Filters sheet.
      if (width < 768) {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toBeHidden();
        await page.getByRole("button", { name: "Filters (2 selected)" }).click();
        const sheet = page.getByRole("dialog", { name: "Filters" });
        await expect(sheet.getByText(/^Custom dates: /)).toBeVisible();
        await check();
      }
    });
  }
}

// Search (T-W2.05) shares Explore's filters and this mocked backend.
test("search from For You: Enter opens Search, the picker sets the area, reload keeps both", async ({
  page,
}) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const field = page.getByRole("searchbox", { name: "Search" });
  await field.fill("  doubles ");
  await field.press("Enter");
  await expect(page).toHaveURL("/search?q=doubles");
  await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();
  await expect.poll(() => calls.lists.at(-1)?.get("q")).toBe("doubles");

  await page.getByRole("button", { name: "Area: Cheras" }).click();
  const picker = page.getByRole("dialog", { name: "Choose an area" });
  await picker.getByRole("button", { name: "Selangor" }).click();
  await picker.getByRole("button", { name: "Petaling Jaya" }).click();
  await expect(page).toHaveURL(`/search?q=doubles&area=${PJ}`);
  await expect.poll(() => calls.lists.at(-1)?.get("area_id")).toBe(PJ);

  await page.reload();
  await expect(page).toHaveURL(`/search?q=doubles&area=${PJ}`);
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("doubles");
  await expect(page.getByRole("button", { name: "Area: Selangor · Petaling Jaya" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
});

test("Ctrl+K focuses the search field on Search", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/search");
  await expect(page.getByText("Search activity titles, then press Enter.")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("searchbox", { name: "Search" })).toBeFocused();
});

for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Search has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/search?q=doubles&area=${PJ}`);
      await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
      const check = async () => {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
      };
      await check();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      // The field is one control high, not stretched by the page's column layout.
      expect((await page.getByRole("search").boundingBox())?.height).toBeLessThanOrEqual(48);
      await page.getByRole("button", { name: "Area: Selangor · Petaling Jaya" }).click();
      await expect(page.getByRole("dialog", { name: "Choose an area" })).toBeVisible();
      await check();
    });
  }
}
