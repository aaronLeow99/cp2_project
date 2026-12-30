import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { expectBackCloses, gotoFromOutside } from "./back";

const COUNTRY = "00000000-0000-4000-8000-000000000010";
const SELANGOR = "00000000-0000-4000-8000-000000000011";
const PJ = "00000000-0000-4000-8000-000000000012";
const PERLIS = "00000000-0000-4000-8000-000000000013";
const SPORTS = "00000000-0000-4000-8000-000000000031";

const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: null,
  interests: [{ category_id: SPORTS }],
  home_point: null,
  consents: [],
};

const regions = [
  { id: COUNTRY, parent_id: null, level: "country", code: "my", name: "Malaysia", sort_order: 0 },
  {
    id: SELANGOR,
    parent_id: COUNTRY,
    level: "state",
    code: "sgr",
    name: "Selangor",
    sort_order: 1,
  },
  { id: PERLIS, parent_id: COUNTRY, level: "state", code: "pls", name: "Perlis", sort_order: 2 },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
];

const categories = [
  {
    id: SPORTS,
    code: "sports",
    name: "Sports",
    icon: "trophy",
    is_pilot: true,
    is_outdoor: false,
    asks_level: true,
    sort_order: 0,
  },
];

function activity(id: string, title: string, areaId: string) {
  return {
    id,
    public_slug: `slug-${id}`,
    title,
    description: "",
    category_id: SPORTS,
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: "Mei Ling",
    status: "published",
    starts_at: "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    level: "all_levels",
    fee_minor_units: 0,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: 3,
    waitlist_count: 0,
    cancelled_at: null,
    version: 1,
    venue: {
      id: "00000000-0000-4000-8000-000000000050",
      name: "Community hall",
      address: null,
      area_id: areaId,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: "area",
      maps_url: null,
    },
  };
}

const BY_REGION = {
  all: [activity("all-1", "Malaysia Open Doubles", PJ)],
  pj: [activity("pj-1", "PJ Night Badminton", PJ)],
  perlis: [] as ReturnType<typeof activity>[],
};

async function mockBackend(page: Page, { locale = "en", theme = "light" } = {}) {
  let browseRegionId: string | null = null;
  const patches: unknown[] = [];

  const currentItems = () => {
    if (browseRegionId === PJ) return BY_REGION.pj;
    if (browseRegionId === PERLIS) return BY_REGION.perlis;
    return BY_REGION.all;
  };

  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/users/me", (route) => route.fulfill({ json: profile }));
  await page.route("**/api/v1/users/me/settings", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as { browse_region_id?: string | null };
      patches.push(body);
      if ("browse_region_id" in body) browseRegionId = body.browse_region_id ?? null;
    }
    return route.fulfill({
      json: { locale, theme, browse_region_id: browseRegionId, email_notifications: true },
    });
  });
  await page.route("**/api/v1/regions*", (route) => {
    const includeEmpty =
      new URL(route.request().url()).searchParams.get("include_empty") === "true";
    const items = includeEmpty ? regions : regions.filter((r) => r.id !== PERLIS);
    return route.fulfill({ json: { items } });
  });
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: categories } }),
  );
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [SPORTS], is_default: false } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/recommendations?*", (route) =>
    route.fulfill({
      json: {
        recommendation_id: "00000000-0000-4000-8000-000000000060",
        items: currentItems().map((item, index) => ({
          impression_id: null,
          position: index + 1,
          activity: item,
        })),
      },
    }),
  );
  await page.route("**/api/v1/activities/home-sections*", (route) =>
    route.fulfill({
      json: { sections: [{ category_id: SPORTS, items: currentItems() }] },
    }),
  );
  await page.route("**/api/v1/activities?*", (route) => {
    const items = currentItems();
    return route.fulfill({ json: { items, next_cursor: null, total_count: items.length } });
  });

  return { patches };
}

test("desktop popover changes browse region on any page and updates Home and Explore together", async ({
  page,
}) => {
  const { patches } = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Visible on Home (defaults to Malaysia).
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Malaysia Open Doubles/ }).first()).toBeVisible();
  const trigger = page.getByRole("button", { name: "Browse region: Malaysia" });
  await expect(trigger).toBeVisible();

  // Open popover on Home, drill into Selangor -> Petaling Jaya.
  await trigger.click();
  const popover = page.getByRole("dialog", { name: "Browse region" });
  await expect(popover).toBeVisible();
  await popover.getByRole("button", { name: "Selangor" }).click();
  await popover.getByRole("button", { name: "Petaling Jaya" }).click();
  await expect(popover).toBeHidden();
  expect(patches).toEqual([{ browse_region_id: PJ }]);

  // Home refreshes immediately to PJ activities.
  await expect(
    page.getByRole("button", { name: "Browse region: Petaling Jaya, Selangor" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /PJ Night Badminton/ }).first()).toBeVisible();

  // Navigate to Explore: Explore shows the updated region and its activities.
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Explore" })
    .click();
  await expect(page.getByText("Activities in Petaling Jaya, Selangor")).toBeVisible();
  await expect(page.getByRole("link", { name: /PJ Night Badminton/ })).toBeVisible();

  // Change to a state without areas (Perlis) from Explore, and see Explore update.
  await page.getByRole("button", { name: "Browse region: Petaling Jaya, Selangor" }).click();
  await popover.getByRole("button", { name: "Back to states" }).click();
  await popover.getByRole("button", { name: "Perlis" }).click();
  await expect(popover).toBeHidden();
  expect(patches.at(-1)).toEqual({ browse_region_id: PERLIS });
  await expect(page.getByText("Activities in Perlis")).toBeVisible();
  await expect(page.getByText("Nothing is planned in Perlis yet.")).toBeVisible();

  // Visible on Settings too, and switching back to All of Malaysia sends null.
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(page.getByRole("button", { name: "Browse region: Perlis" })).toBeVisible();
  await page.getByRole("button", { name: "Browse region: Perlis" }).click();
  await popover.getByRole("button", { name: "All of Malaysia" }).click();
  await expect(popover).toBeHidden();
  expect(patches.at(-1)).toEqual({ browse_region_id: null });
  await expect(page.getByRole("button", { name: "Browse region: Malaysia" })).toBeVisible();
});

test("phone top bar opens a bottom sheet for browse region with no horizontal overflow", async ({
  page,
}) => {
  const { patches } = await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");

  const trigger = page.getByRole("button", { name: "Browse region: Malaysia" });
  await expect(trigger).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  await trigger.click();
  const sheet = page.getByRole("dialog", { name: "Browse region" });
  await expect(sheet).toBeVisible();
  // Bottom sheet sits at the bottom edge of the phone viewport.
  const box = (await sheet.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThanOrEqual(810);

  await sheet.getByRole("button", { name: "Selangor" }).click();
  await sheet.getByRole("button", { name: "Petaling Jaya" }).click();
  await expect(sheet).toBeHidden();
  expect(patches).toEqual([{ browse_region_id: PJ }]);
  await expect(
    page.getByRole("button", { name: "Browse region: Petaling Jaya, Selangor" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

for (const width of [375, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`browse region picker has no axe violations at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      await mockBackend(page, { theme: scheme });
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await page.getByRole("button", { name: "Browse region: Malaysia" }).click();
      await expect(page.getByRole("dialog", { name: "Browse region" })).toBeVisible();
      await waitForFiniteAnimations(page);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
    });
  }
}

for (const [locale, triggerName, allName] of [
  ["zh-CN", "浏览地区：马来西亚", "全马来西亚"],
  ["ms", "Kawasan carian: Malaysia", "Seluruh Malaysia"],
] as const) {
  test(`browse region picker works in ${locale}`, async ({ page }) => {
    await mockBackend(page, { locale });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: triggerName }).click();
    await expect(page.getByRole("button", { name: allName })).toBeVisible();
  });
}

test("Back closes the region sheet on a phone, and a reload opens it again", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoFromOutside(page, "/");
  await expectBackCloses(page, {
    dialog: page.getByRole("dialog", { name: "Browse region" }),
    open: () => page.getByRole("button", { name: "Browse region: Malaysia" }).click(),
    param: "open=region",
  });
});
