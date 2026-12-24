import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Manifest } from "vite";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { useProductionCsp } from "./production-csp";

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
  ["fitness-wellness", "dumbbell"],
  ["sports", "trophy"],
  ["tabletop-games", "dice"],
].map(([code, icon], index) => ({
  id: `00000000-0000-4000-8000-00000000003${index}`,
  code,
  name: code,
  icon,
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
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
    level: "all_levels",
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
  const sports = page.getByRole("region", { name: "Sports" });
  await expect(sports.getByRole("link", { name: "See all Sports" })).toHaveAttribute(
    "href",
    "/explore?cat=sports",
  );
  await expect(sports.getByRole("link").filter({ hasNotText: "See all" })).toHaveCount(1);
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

/** What the aurora of a card shows now (src/styles/aurora.css). */
const aurora = (card: Locator) =>
  card.evaluate((link) => {
    const part = (selector: string) => getComputedStyle(link.querySelector(selector)!);
    return {
      lift: part(".aurora-lift").transform,
      still: Number(part(".aurora-halo").opacity),
      moving: part(".aurora-near").display === "none" ? 0 : Number(part(".aurora-near").opacity),
      light: part("[data-light]").transform,
    };
  });
const RESTING = { lift: "none", still: 0, moving: 0, light: "none" };

for (const scheme of ["light", "dark"] as const) {
  test(`a hovered card lifts 4 px and its light follows the mouse in ${scheme}`, async ({
    page,
  }) => {
    await mockBackend(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const cards = page.getByRole("region", { name: "Picked for you" }).getByRole("link");
    await expect(cards).toHaveCount(3);
    const [card, neighbour] = [cards.first(), cards.nth(1)];
    expect(await aurora(card)).toEqual(RESTING);

    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + 60);
    await waitForFiniteAnimations(page);
    const first = await aurora(card);
    expect(first).toMatchObject({ lift: "matrix(1, 0, 0, 1, 0, -4)", moving: 1 });
    expect(await aurora(neighbour)).toEqual(RESTING);
    // 100 px to the right and 80 px down: the light moves by the same distance.
    await page.mouse.move(box.x + 140, box.y + 140);
    const place = (matrix: string) =>
      matrix
        .match(/-?[\d.]+/g)!
        .slice(-2)
        .map(Number);
    const [x, y] = place(first.light);
    await expect.poll(async () => place((await aurora(card)).light)).toEqual([x + 100, y + 80]);

    // The text of the hovered card is still readable (axe measures the contrast).
    await waitForFiniteAnimations(page);
    const result = await new AxeBuilder({ page })
      .include('[href="/a/game-1"]')
      .withRules(["color-contrast"])
      .analyze();
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
    expect(result.passes.map((pass) => pass.id)).toContain("color-contrast");

    await page.mouse.move(5, 5);
    await waitForFiniteAnimations(page);
    expect(await aurora(card)).toMatchObject({ lift: "none", still: 0, moving: 0 });
  });
}

test("a card lights up on keyboard focus and on a press, and keeps its focus ring", async ({
  page,
}) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const cards = page.getByRole("region", { name: "Picked for you" }).getByRole("link");
  await expect(cards).toHaveCount(3);
  await page.getByRole("tab", { name: "For You" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(cards.first()).toBeFocused();
  await waitForFiniteAnimations(page);
  expect(await aurora(cards.first())).toMatchObject({ still: 1, moving: 0 });
  await expect(cards.first()).toHaveCSS("outline-style", "solid");
  await expect(cards.first()).toHaveCSS("outline-width", "2px");

  const box = (await cards.nth(1).boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 60);
  await page.mouse.down();
  await waitForFiniteAnimations(page);
  expect(await aurora(cards.nth(1))).toMatchObject({
    still: 1,
    lift: "matrix(0.975, 0, 0, 0.975, 0, 0)",
  });
  // Let go outside the card, so it does not open.
  await page.mouse.move(5, 5);
  await page.mouse.up();
});

test("with reduced motion a hovered card gets a still edge and the sky holds still", async ({
  page,
}) => {
  await mockBackend(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = page.getByRole("region", { name: "Picked for you" }).getByRole("link").first();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 60);
  await page.mouse.move(box.x + 90, box.y + 90);
  await waitForFiniteAnimations(page);
  expect(await aurora(card)).toEqual({ lift: "none", still: 1, moving: 0, light: "none" });
  await expect(card.locator(".aurora-halo")).toHaveCSS("transition-duration", "0.1s, 0.1s");
  const canvas = page.locator("[data-star-field] canvas");
  await expect(canvas).toHaveAttribute("data-drawn", "");
  await expect(canvas).toHaveCSS("animation-name", "none");
});

test("on a laptop with a touch screen a finger does not leave a card lit", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = page.getByRole("region", { name: "Picked for you" }).getByRole("link").first();
  await card.hover();
  await waitForFiniteAnimations(page);
  expect(await aurora(card)).toMatchObject({ lift: "matrix(1, 0, 0, 1, 0, -4)", moving: 1 });
  // The mouse holds `:hover` on the card, as a finger does after it has left.
  await card.dispatchEvent("pointerover", { pointerType: "touch" });
  await waitForFiniteAnimations(page);
  expect(await card.evaluate((link) => link.matches(":hover"))).toBe(true);
  expect(await aurora(card)).toMatchObject({ lift: "none", still: 0, moving: 0 });
});

// A finger leaves `:hover` behind on whatever it touched. Playwright's own touch sets neither `:hover`
// nor `:active`, so the mouse stands in for the finger here.
test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1280, height: 800 } });

  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`a touched card does not stay lit, motion ${reducedMotion}`, async ({ page }) => {
      await mockBackend(page);
      await page.emulateMedia({ reducedMotion });
      await page.goto("/");
      const card = page.getByRole("region", { name: "Picked for you" }).getByRole("link").first();
      await card.hover();
      expect(await card.evaluate((link) => link.matches(":hover"))).toBe(true);
      await waitForFiniteAnimations(page);
      expect(await aurora(card)).toEqual(RESTING);
    });
  }

  test("a press lights a card, a sidebar item, Create activity and a main button at once", async ({
    page,
  }) => {
    await mockBackend(page);
    await page.goto("/");
    const card = page.getByRole("region", { name: "Picked for you" }).getByRole("link").first();
    const explore = page.getByRole("link", { name: "Explore", exact: true });
    const create = page.getByRole("link", { name: "Create activity", exact: true }).first();
    const main = page.getByRole("complementary").getByRole("link", { name: "Create activity" });
    const opacity = (element: Locator, part: string) =>
      element.evaluate((node, pseudo) => Number(getComputedStyle(node, pseudo).opacity), part);
    for (const [target, light] of [
      [card, async () => (await aurora(card)).still],
      [explore, () => opacity(explore, "::before")],
      [create, () => opacity(create, "::after")],
      [main, () => opacity(main, "::after")],
    ] as const) {
      await target.hover();
      expect(await light()).toBe(0);
      await page.mouse.down();
      // No waiting here: a quick tap is over before a fade in would show.
      expect(await light()).toBe(1);
      // Let go somewhere else, so it does not open.
      await page.mouse.move(640, 5);
      await page.mouse.up();
      await expect.poll(light).toBe(0);
    }
    await expect(page).toHaveURL("/");
  });
});

test("in high contrast mode a card keeps its edge and the open page its line", async ({ page }) => {
  await mockBackend(page);
  await page.emulateMedia({ forcedColors: "active" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = page.getByRole("region", { name: "Picked for you" }).getByRole("link").first();
  await expect(card.locator(".aurora-lift")).toHaveCSS("border-top-width", "1px");
  await expect(card.locator(".aurora-lift")).toHaveCSS("border-top-style", "solid");
  const colours = await page.locator("[data-selection-line]").evaluate((line) => {
    const text = document.createElement("span");
    text.style.color = "CanvasText";
    line.append(text);
    const system = getComputedStyle(text).color;
    text.remove();
    return { line: getComputedStyle(line).backgroundColor, system };
  });
  expect(colours.line).toBe(colours.system);
});

for (const width of [375, 768, 1440]) {
  test(`at ${width}px the sky is drawn and ends above the first heading`, async ({ page }) => {
    await mockBackend(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const canvas = page.locator("[data-star-field] canvas");
    await expect(canvas).toHaveAttribute("data-drawn", "");
    await expect(canvas).toHaveCSS("animation-name", "star-pan");
    const painted = await canvas.evaluate((element) => {
      const { width, height } = element as HTMLCanvasElement;
      const pen = (element as HTMLCanvasElement).getContext("2d")!;
      return pen.getImageData(0, 0, width, height).data.some((value) => value > 0);
    });
    expect(painted).toBe(true);
    const sky = (await page.locator("[data-star-field]").boundingBox())!;
    const heading = (await page.getByRole("heading", { name: "Picked for you" }).boundingBox())!;
    expect(sky.y + sky.height).toBeLessThanOrEqual(heading.y);
    // The moving canvas is wider than its place; the page still does not scroll sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

// The built files: in development every module is a request of its own.
test.describe("the star drawings of the cards", () => {
  const drawings = () => {
    const manifest: Manifest = JSON.parse(
      readFileSync(path.join(import.meta.dirname, "../dist/.vite/manifest.json"), "utf8"),
    );
    // No entry of its own means that a page imports it directly again, so every page downloads it.
    const chunk = manifest["src/components/common/ActivityPlaceholder.tsx"];
    expect(chunk?.isDynamicEntry).toBe(true);
    return `/${chunk.file}`;
  };
  const requests = (page: Page) => {
    const names: string[] = [];
    page.on("request", (request) => names.push(new URL(request.url()).pathname));
    return names;
  };

  test("are not downloaded for sign-in, which only draws its own sky", async ({ page }) => {
    const names = requests(page);
    await mockBackend(page);
    await page.route("**/api/v1/users/me", (route) =>
      route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } }),
    );
    await useProductionCsp(page);
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in to GatherX" })).toBeVisible();
    await expect(page.locator("[data-star-field] canvas")).toHaveAttribute("data-drawn", "");
    expect(names).not.toContain(drawings());
  });

  test("are not downloaded for Settings, and come with the first cards", async ({ page }) => {
    const names = requests(page);
    await mockBackend(page);
    await useProductionCsp(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings/account");
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(names).not.toContain(drawings());
    await page.getByRole("link", { name: "For You", exact: true }).click();
    const cards = page.getByRole("region", { name: "Picked for you" }).getByRole("link");
    await expect(cards).toHaveCount(3);
    await expect(cards.locator("[data-placeholder]")).toHaveCount(3);
    expect(names).toContain(drawings());
  });

  for (const width of [375, 1440]) {
    test(`come late without moving a card at ${width}px`, async ({ page }) => {
      await mockBackend(page);
      await useProductionCsp(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(`**${drawings()}`, async (route) => {
        await held;
        await route.fallback();
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const cards = page.locator("a.aurora-card");
      await expect(cards).toHaveCount(4);
      await page.evaluate(() => document.fonts.ready);
      // Every part of every card: place and size, before and after the stars.
      const layout = () =>
        cards.evaluateAll((links) =>
          links.map((link) =>
            [link, ...link.querySelectorAll("h3, .aspect-video, [data-level]")].map((part) => {
              const { x, y, width, height } = part.getBoundingClientRect();
              return [x, y, width, height];
            }),
          ),
        );
      // The cards rise when the page opens; that is not the movement this test is about.
      await waitForFiniteAnimations(page);
      const before = await layout();
      await expect(cards.locator("[data-placeholder]")).toHaveCount(0);
      release();
      await expect(cards.locator("[data-placeholder]")).toHaveCount(4);
      await waitForFiniteAnimations(page);
      expect(await layout()).toEqual(before);
    });
  }

  test("are left out when they cannot be downloaded, and the card is still complete", async ({
    page,
  }) => {
    await mockBackend(page);
    await useProductionCsp(page);
    await page.route(`**${drawings()}`, (route) => route.abort());
    const failed = page.waitForEvent("requestfailed", (request) =>
      request.url().endsWith(drawings()),
    );
    await page.goto("/");
    await failed;
    const picked = page.getByRole("region", { name: "Picked for you" });
    await expect(picked.getByRole("link")).toHaveCount(3);
    await expect(picked.getByRole("link").first()).toHaveAccessibleName(
      /Friday night futsal.*Cheras · RM 12.*All levels.*5\/8 joined/,
    );
    await expect(picked.locator("[data-placeholder]")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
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
      const sports = page.getByRole("region", { name: "Sports" });
      await expect(sports.getByRole("link", { name: "See all Sports" })).toHaveAttribute(
        "href",
        "/explore?cat=sports",
      );
      await expect(sports.getByRole("link").filter({ hasNotText: "See all" })).toHaveCount(1);
      await waitForFiniteAnimations(page);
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
      const sports = page.getByRole("region", { name: "Sports" });
      await expect(sports.getByRole("link", { name: "See all Sports" })).toHaveAttribute(
        "href",
        "/explore?cat=sports",
      );
      await expect(sports.getByRole("link").filter({ hasNotText: "See all" })).toHaveCount(1);
      const createPrompt = page.getByRole("heading", { name: "Short a player?" });
      if (width === 1440) {
        await expect(page.getByRole("link", { name: /Upcoming board games/ })).toBeVisible();
        await expect(createPrompt).toBeVisible();
        await expect(
          page.getByRole("main").getByRole("link", { name: "Create activity", exact: true }),
        ).toHaveAttribute("href", "/create");
      } else {
        await expect(createPrompt).toBeHidden();
      }
      await waitForFiniteAnimations(page);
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
