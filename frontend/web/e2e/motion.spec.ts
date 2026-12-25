import { expect, test, type Page } from "@playwright/test";
import { waitForFiniteAnimations } from "./animations";

// Type, motion and waiting states (ui-spec 3.3, 3.7, 9.3) with a mocked backend.
const AREA = "00000000-0000-4000-8000-000000000020";
const RSVP = "00000000-0000-4000-8000-000000000201";
const category = {
  id: "00000000-0000-4000-8000-000000000030",
  code: "sports",
  name: "Sports",
  icon: "trophy",
  is_pilot: true,
  is_outdoor: false,
  asks_level: false,
  sort_order: 0,
};

function activity(index: number, title = `Friday futsal ${index}`, joined = false) {
  return {
    id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`,
    public_slug: `Game${index}abcde`,
    title,
    description: "Bring water.",
    category_id: category.id,
    asks_level: false,
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: "Mei Ling",
    organiser_hidden: false,
    status: "published",
    starts_at: "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    level: "all_levels",
    fee_minor_units: 1200,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: 6,
    waitlist_count: 0,
    cancelled_at: null,
    version: 1,
    viewer: {
      role: joined ? "member" : "visitor",
      actions: joined ? ["leave"] : ["join"],
      join_blocked: null,
      last_level: null,
      rsvp: joined
        ? {
            id: RSVP,
            status: "confirmed",
            version: 2,
            queued_at: "2099-12-01T00:00:00Z",
            offer_expires_at: null,
            position: null,
            level: null,
          }
        : null,
    },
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

type World = {
  title?: string;
  /** Holds the recommendations back until it resolves. */
  picks?: Promise<void>;
  /** Holds a join back until it resolves. */
  join?: Promise<void>;
};

async function mockBackend(page: Page, world: World = {}) {
  const reads = { picks: 0 };
  let joined = false;
  const json = (pattern: string, body: () => unknown) =>
    page.route(`**/api/v1/${pattern}`, (route) => route.fulfill({ json: body() }));
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await json("users/me", () => ({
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
  }));
  await json("regions", () => ({
    items: [
      {
        id: AREA,
        parent_id: null,
        level: "state",
        code: "kl",
        name: "Kuala Lumpur",
        sort_order: 0,
      },
    ],
  }));
  await json("categories", () => ({ items: [category] }));
  await json("users/me/category-prefs", () => ({ category_ids: [category.id], is_default: true }));
  await json("users/me/rsvps?*", () => ({ items: [], next_cursor: null }));
  await json("activities?*", () => ({
    items: Array.from({ length: 8 }, (_, index) => activity(index + 10)),
    next_cursor: null,
  }));
  await json("activities/Game1abcde", () => activity(1, world.title, joined));
  await page.route("**/api/v1/activities/*/rsvps", async (route) => {
    await world.join;
    joined = true;
    await route.fulfill({
      json: {
        id: RSVP,
        activity_id: activity(1).id,
        status: "confirmed",
        version: 2,
        queued_at: "2099-12-01T00:00:00Z",
        offer_expires_at: null,
      },
    });
  });
  await page.route("**/api/v1/recommendations?*", async (route) => {
    reads.picks += 1;
    if (reads.picks === 1) await world.picks;
    await route
      .fulfill({
        json: {
          recommendation_id: "00000000-0000-4000-8000-000000000060",
          items: Array.from({ length: 8 }, (_, index) => ({
            impression_id: `00000000-0000-4000-8000-00000000007${index}`,
            position: index + 1,
            activity: activity(index + 1),
          })),
        },
      })
      // The page cancelled the first request when "Try again" sent a new one.
      .catch(() => undefined);
  });
  await page.route("**/api/v1/recommendations/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  return reads;
}

const picked = (page: Page) => page.getByRole("region", { name: "For You" });

/** Font size, line height, weight and letter spacing as the browser uses them. */
const type = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const { fontSize, lineHeight, fontWeight, letterSpacing, fontFamily } =
        getComputedStyle(element);
      return {
        size: `${parseFloat(fontSize)}/${parseFloat(lineHeight)}`,
        weight: fontWeight,
        spacing: letterSpacing === "normal" ? 0 : parseFloat(letterSpacing) / parseFloat(fontSize),
        font: fontFamily.split(",")[0].replaceAll('"', ""),
      };
    });

for (const [name, width, title, h2, body] of [
  ["a phone", 375, "36/40", "22/28", "16/24"],
  ["a desktop", 1440, "44/48", "22/28", "14/21"],
] as const) {
  test(`text has the sizes of the spec on ${name}`, async ({ page }) => {
    await mockBackend(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/a/Game1abcde");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const heading = await type(page, "h1");
    expect(heading).toMatchObject({ size: title, weight: "600", font: "Inter" });
    expect(heading.spacing).toBeCloseTo(-0.04, 3);
    expect(await type(page, "h2")).toMatchObject({ size: h2, weight: "600" });
    expect(await type(page, "h2 + p")).toMatchObject({ size: body, weight: "400", spacing: 0 });
  });
}

test("a long title is smaller below 1024 px, is never cut, and Chinese is not set tighter", async ({
  page,
}) => {
  const title = `周五晚上羽毛球双打，中级水平，欢迎新朋友一起来 ${"Badminton".repeat(6)}`;
  await mockBackend(page, { title });
  for (const [width, size] of [
    [375, "27/34"],
    [768, "32/38"],
    [1440, "44/48"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/a/Game1abcde");
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText(title);
    expect(await type(page, "h1")).toMatchObject({ size, spacing: 0 });
    expect(
      await heading.evaluate((element) => element.scrollWidth <= element.clientWidth),
      `the title fits at ${width} px`,
    ).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
});

for (const path of ["/", "/a/Game1abcde"]) {
  test(`${path} holds with text at 200%`, async ({ page }) => {
    await mockBackend(page);
    // A 1280 px window at 200% gives the page half of it.
    await page.setViewportSize({ width: 640, height: 450 });
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
    await waitForFiniteAnimations(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test("a skeleton waits 300 ms, never says Loading on screen, and offers Try again after 10 s", async ({
  page,
}) => {
  await page.clock.install();
  let release = () => {};
  const reads = await mockBackend(page, { picks: new Promise((resolve) => (release = resolve)) });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const shape = picked(page).locator(".wait-delay");
  await expect(shape).toHaveCount(1);
  const timing = await shape.evaluate((element) => {
    const { animationName, animationDelay, animationFillMode } = getComputedStyle(element);
    const light = getComputedStyle(element, "::after");
    return {
      animationName,
      animationFillMode,
      delay: parseFloat(animationDelay),
      light: `${light.animationName} ${light.animationDuration}`,
    };
  });
  expect(timing).toMatchObject({
    animationName: "fade-in",
    animationFillMode: "backwards",
    light: "starlight 1.6s",
  });
  // Up to 300 ms: less when the page's own code and text were waited for just before.
  expect(timing.delay).toBeLessThanOrEqual(0.3);
  const status = picked(page).getByRole("status");
  await expect(status).toHaveText("Loading…");
  expect((await status.boundingBox())!.width).toBeLessThanOrEqual(1);

  await page.clock.runFor(10_500);
  await expect(status).toHaveText("This is taking longer than usual.");
  await expect(status).toBeVisible();
  const before = reads.picks;
  await picked(page).getByRole("button", { name: "Try again" }).click();
  await expect(picked(page).getByRole("link")).toHaveCount(8);
  expect(reads.picks).toBe(before + 1);
  release();
});

test("the first six cards of a list rise one after another, and no more", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(picked(page).getByRole("link")).toHaveCount(8);
  const cards = await picked(page)
    .locator(".cards-enter > *")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const { animationName, animationDuration, animationDelay } = getComputedStyle(element);
        return animationName === "none" ? "none" : `${animationDuration} after ${animationDelay}`;
      }),
    );
  expect(cards).toEqual([
    "0.32s after 0s",
    "0.32s after 0.04s",
    "0.32s after 0.08s",
    "0.32s after 0.12s",
    "0.32s after 0.16s",
    "0.32s after 0.2s",
    "none",
    "none",
  ]);
});

test("a pending button keeps its label and width, and a confirmed place shows one ring", async ({
  page,
}) => {
  let release = () => {};
  await mockBackend(page, { join: new Promise((resolve) => (release = resolve)) });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/a/Game1abcde");
  const button = page.getByRole("button", { name: "Join activity" });
  await waitForFiniteAnimations(page);
  await button.scrollIntoViewIfNeeded();
  const before = (await button.boundingBox())!;
  await button.click();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(button.locator("[data-pending-star]")).toHaveCSS("animation-delay", "0.3s");
  await page.mouse.move(5, 5);
  await expect.poll(() => button.boundingBox()).toEqual(before);

  // The ring lives for 700 ms, so the page itself notes where it was.
  await page.evaluate(() => {
    const seen: number[][] = [];
    Object.assign(window, { rings: seen });
    new MutationObserver(() => {
      const ring = document.querySelector<HTMLElement>("[data-join-ring]");
      if (ring && ring.dataset.noted === undefined) {
        ring.dataset.noted = "";
        const bar = ring.offsetParent!.getBoundingClientRect();
        seen.push([bar.left + 1 + ring.offsetLeft, ring.offsetWidth]);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  release();
  await expect(page.getByRole("button", { name: "Leave" })).toBeVisible();
  await expect(page.locator("[data-join-ring]")).toHaveCount(0);
  const rings = await page.evaluate(() => (window as unknown as { rings: number[][] }).rings);
  expect(rings).toHaveLength(1);
  expect(Math.abs(rings[0][0] - before.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(rings[0][1] - before.width)).toBeLessThanOrEqual(2);
});

test("on a phone the activity bar stays in its place while its page fades in", async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await picked(page).getByRole("link").first().click();
  await page.getByRole("dialog").getByRole("link", { name: "View details" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const bar = page.getByRole("region", { name: "Your place" });
  await expect(bar).toBeVisible();
  const enter = page.locator(".page-enter");
  await expect(enter).toHaveCount(1);
  await expect(enter).toHaveCSS("animation-name", "fade-in");
  const box = (await bar.boundingBox())!;
  expect(box.y + box.height).toBeLessThan(812);
});

/** Every element whose animation or transition could move it, as `tag.class: what`. */
const movers = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const animation of document.getAnimations()) {
      const effect = animation.effect as KeyframeEffect;
      const moved = effect
        .getKeyframes()
        .some((frame) => ["transform", "translate", "scale", "rotate"].some((key) => key in frame));
      if (moved)
        found.push(`${effect.target?.className} runs ${(animation as CSSAnimation).animationName}`);
    }
    for (const element of document.querySelectorAll("*")) {
      const style = getComputedStyle(element);
      const names = style.transitionProperty.split(", ");
      const times = style.transitionDuration.split(", ").map(parseFloat);
      names.forEach((name, index) => {
        if (
          /^(all|transform|translate|scale|rotate)$/.test(name) &&
          times[index % times.length] > 0.1
        )
          found.push(`${element.tagName}.${element.getAttribute("class")}: ${name}`);
      });
    }
    return found;
  });

test("with reduced motion nothing moves: pages, cards, menus, dialogs and skeletons only fade", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release = () => {};
  await mockBackend(page, { picks: new Promise((resolve) => (release = resolve)) });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const shape = picked(page).locator(".wait-delay");
  await expect(shape).toHaveCount(1);
  expect(
    await shape.evaluate((element) => getComputedStyle(element, "::after").display),
    "the skeleton has no light",
  ).toBe("none");
  expect(await movers(page)).toEqual([]);
  release();
  await expect(picked(page).getByRole("link")).toHaveCount(8);
  expect(await movers(page)).toEqual([]);

  const account = page.getByRole("button", { name: "Ada Lovelace" });
  await account.click();
  const menu = page.getByRole("menu");
  await expect(menu).toHaveCSS("animation-duration", "0.1s");
  expect(await movers(page)).toEqual([]);
  // What the keyframes really do half way: the menu keeps its size and place.
  const halfway = await menu.evaluate((element) => {
    const [animation] = element.getAnimations();
    if (!animation) return "none";
    animation.pause();
    animation.currentTime = 50;
    const { transform } = getComputedStyle(element);
    animation.finish();
    return transform;
  });
  expect(halfway).toBe("none");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Explore", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
  expect(await movers(page)).toEqual([]);
});
