import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route, type WebSocketRoute } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expectNoCspViolations, useProductionCsp } from "./production-csp";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";

// The activity page (T-W2.06) and its actions (T-W3.02) with a mocked backend (page.route).
const AREA = "00000000-0000-4000-8000-000000000020";
const STATE = "00000000-0000-4000-8000-000000000021";
const VIEWER = "00000000-0000-4000-8000-000000000001";
const profile: Profile = {
  id: VIEWER,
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
const badminton = {
  id: "00000000-0000-4000-8000-000000000031",
  code: "sports",
  name: "sports",
  icon: "trophy",
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
  sort_order: 1,
};
/** Where `World.asksLevel` is off, the same category asks no level, so joins go straight through. */
const category = (world: World) => ({ ...badminton, asks_level: world.asksLevel === true });
const ADDRESS = "Dewan Komuniti Cheras, Jalan Cheras 9, 56100 Kuala Lumpur";
const MAPS = "https://www.google.com/maps/search/?api=1&query=Cheras+community+hall";

/** What the mocked server says about the viewer (`ActivityView.viewer`, T-W3.02). */
type World = {
  role: "host" | "member" | "offered" | "waitlisted" | "visitor";
  actions: string[];
  joinBlocked?: string | null;
  rsvpStatus?: string | null;
  offerUntil?: string | null;
  position?: number | null;
  status?: string;
  startsAt?: string;
  fee?: number;
  confirmed?: number;
  waiting?: number;
  /** The host keeps their name private and the viewer is outside the activity (T-W6.01). */
  hostHidden?: boolean;
  /** The answer to each join, accept or cancel. */
  answer?: { status: number; json: unknown };
  /** How the world changes once an RSVP request is answered (what the refetch then shows). */
  after?: Partial<World>;
  /** PR 6: the category asks a joiner's level; the activity's level; the viewer's own and last. */
  asksLevel?: boolean;
  level?: string;
  rsvpLevel?: string | null;
  lastLevel?: string | null;
};

const VISITOR: World = { role: "visitor", actions: ["join"] };
const MEMBER: World = { role: "member", actions: ["leave"], rsvpStatus: "confirmed" };
const RSVP_ID = "00000000-0000-4000-8000-000000000201";

function activity(world: World) {
  const member = ["host", "member", "offered"].includes(world.role);
  return {
    id: "00000000-0000-4000-8000-000000000101",
    public_slug: "Game1abcde",
    title: "Doubles night, intermediate",
    description: "Shuttles provided.\nBring indoor shoes and water.",
    category_id: badminton.id,
    asks_level: world.asksLevel === true,
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: world.hostHidden ? "Host" : "Mei Ling",
    organiser_hidden: world.hostHidden === true,
    status: world.status ?? "published",
    starts_at: world.startsAt ?? "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    level: world.level ?? "all_levels",
    fee_minor_units: world.fee ?? 1200,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: world.confirmed ?? 3,
    waitlist_count: world.waiting ?? 0,
    cancelled_at: world.status === "cancelled" ? "2099-12-10T00:00:00Z" : null,
    version: 1,
    viewer: {
      role: world.role,
      actions: world.actions,
      join_blocked: world.joinBlocked ?? null,
      last_level: world.lastLevel ?? null,
      rsvp: world.rsvpStatus
        ? {
            id: RSVP_ID,
            status: world.rsvpStatus,
            version: 2,
            queued_at: "2099-12-01T00:00:00Z",
            offer_expires_at: world.offerUntil ?? null,
            position: world.position ?? null,
            level: world.rsvpLevel ?? null,
          }
        : null,
    },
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

type Sent = { path: string; body: unknown; key: string | null };

/**
 * The mocked backend. `world` is read on every request, so a test changes it and the next
 * refetch shows the new state. Every RSVP request is recorded in the returned list.
 */
async function mockBackend(page: Page, world: World = VISITOR, { signedIn = true } = {}) {
  const sent: Sent[] = [];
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
    route.fulfill({ json: { items: [category(world)] } }),
  );
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [badminton.id], is_default: true } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [activity(world)], next_cursor: null } }),
  );
  await page.route("**/api/v1/activities/Game1abcde", (route) =>
    route.fulfill({ json: activity(world) }),
  );
  const rsvp = async (route: Route) => {
    const request = route.request();
    sent.push({
      path: new URL(request.url()).pathname,
      body: request.postDataJSON() as unknown,
      key: await request.headerValue("Idempotency-Key"),
    });
    const answer = world.answer ?? {
      status: 200,
      json: {
        id: RSVP_ID,
        activity_id: activity(world).id,
        status: "confirmed",
        version: 3,
        queued_at: "2099-12-01T00:00:00Z",
        offer_expires_at: null,
      },
    };
    if (world.after) Object.assign(world, world.after, { after: undefined });
    return route.fulfill(answer);
  };
  await page.route("**/api/v1/activities/*/rsvps", rsvp);
  await page.route("**/api/v1/rsvps/*/accept", rsvp);
  await page.route("**/api/v1/rsvps/*/cancel", rsvp);
  await page.route("**/api/v1/rsvps/*/level", rsvp);
  await page.route("**/api/v1/recommendations", (route) =>
    route.fulfill({
      json: {
        recommendation_id: "00000000-0000-4000-8000-000000000060",
        items: [
          {
            impression_id: "00000000-0000-4000-8000-000000000070",
            position: 1,
            activity: activity(world),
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
  return sent;
}

const title = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Doubles night, intermediate" });
/** The bottom bar: the activity page's one place state (ui-spec Screen patterns). */
const bar = (page: Page) => page.getByRole("region", { name: "Your place" });
/** A toast (sonner): a success is a status, an error an alert. */
const toast = (page: Page, role: "status" | "alert", text: string) =>
  page.locator(`[role="${role}"]`).filter({ hasText: text });

test.describe("production CSP on primary routes", () => {
  test.beforeEach(async ({ page }) => {
    await useProductionCsp(page);
    await page.routeWebSocket("**/ws/me*", () => {});
  });

  for (const [url, heading] of [
    ["/login", "Sign in to GatherX"],
    ["/explore", "Explore"],
    ["/create", "Create an activity"],
    ["/chat", "Messages"],
    ["/notifications", "Notifications"],
    ["/settings/account", "Settings"],
  ]) {
    test(url, async ({ page }) => {
      await mockBackend(page, VISITOR, { signedIn: url !== "/login" });
      await page.route("**/api/v1/users/me/settings", (route) =>
        route.fulfill({ json: { locale: "en", theme: "light" } }),
      );
      await page.route("**/api/v1/chats?*", (route) =>
        route.fulfill({ json: { items: [], next_cursor: null } }),
      );
      await page.route("**/api/v1/notifications?*", (route) =>
        route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } }),
      );
      await page.goto(url);
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await expectNoCspViolations(page);
    });
  }

  test("activity page and a styled confirmation toast", async ({ page }) => {
    await mockBackend(page, { ...VISITOR, after: MEMBER });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto("/a/Game1abcde");
    await expect(title(page)).toBeVisible();
    await page.getByRole("button", { name: "Join activity" }).click();
    const message = toast(page, "status", "You're in. See you there.");
    const item = page.locator("[data-sonner-toast]").filter({ has: message });
    await expect(message).toBeInViewport();
    await expect(page.locator("[data-sonner-toaster]")).toHaveCSS("position", "fixed");
    await expect(item).toHaveCSS("position", "absolute");
    await expectNoCspViolations(page);
    if (process.env.SCREENSHOTS === "1") {
      const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        encoding: "utf8",
      }).trim();
      await page.screenshot({
        path: path.join(
          import.meta.dirname,
          "..",
          "screenshots",
          commit,
          "csp-sonner-toast-1440-light.png",
        ),
      });
    }
  });
});

test("switching accounts clears both tabs even when a private response arrives late", async ({
  page,
  context,
}) => {
  const second = await context.newPage();
  const visitor = {
    ...profile,
    id: "00000000-0000-4000-8000-000000000009",
    username: "visitor",
    email: "visitor@example.com",
    display_name: "Visitor",
  };
  let account: typeof profile | null = profile;
  const member = MEMBER;
  const note = "Private payment instructions";
  const lateSlug = "Game2abcde";
  let finishOld = () => {};
  const held = new Promise<void>((resolve) => {
    finishOld = resolve;
  });
  for (const tab of [page, second]) {
    await tab.setViewportSize({ width: 1440, height: 900 });
    await mockBackend(tab, member);
    await tab.route("**/api/v1/users/me", (route) =>
      account ? route.fulfill({ json: account }) : route.fulfill({ status: 401, json: {} }),
    );
    await tab.route("**/api/v1/activities/Game*abcde", async (route) => {
      const isMember = account?.id === profile.id;
      const response = {
        ...activity(isMember ? member : VISITOR),
        payment_note: isMember ? note : null,
      };
      if (tab === page && isMember && route.request().url().endsWith(lateSlug)) await held;
      await route.fulfill({ json: response });
    });
    await tab.route("**/api/v1/recommendations", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              impression_id: null,
              position: 1,
              activity: {
                ...activity(VISITOR),
                public_slug: lateSlug,
                title: "Late response activity",
              },
            },
          ],
        },
      }),
    );
    await tab.route("**/api/v1/auth/logout", (route) => {
      account = null;
      return route.fulfill({ status: 204 });
    });
    await tab.route("**/api/v1/auth/refresh", (route) => route.fulfill({ status: 401 }));
    await tab.route("**/api/v1/auth/login", (route) => {
      account = visitor;
      return route.fulfill({ status: 204 });
    });
    await tab.goto("/a/Game1abcde");
    await expect(tab.getByText(ADDRESS)).toBeVisible();
    await expect(tab.getByText(note)).toBeVisible();
  }
  const screenshots = process.env.REVIEW_W3_SCREENSHOTS_DIR;
  if (screenshots) await page.screenshot({ path: `${screenshots}/01-member.png`, fullPage: true });
  await page.getByRole("link", { name: "For You", exact: true }).click();
  await Promise.all([
    page.waitForRequest((request) => request.url().endsWith(`/api/v1/activities/${lateSlug}`)),
    page.getByRole("link", { name: /Late response activity/ }).click(),
  ]);
  await second.getByRole("button", { name: /Ada Lovelace/ }).click();
  await second.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText(ADDRESS)).toHaveCount(0);
  await second.getByLabel("Email or username").fill("visitor@example.com");
  await second.getByLabel("Password").fill("correct horse battery");
  await second.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/a/${lateSlug}$`));
  const oldResponse = page.waitForResponse(
    async (response) =>
      response.url().endsWith(`/api/v1/activities/${lateSlug}`) &&
      (await response.json()).payment_note === note,
  );
  finishOld();
  await oldResponse;
  // The request started under the old account key. Its data must stay invisible.
  await expect(page.getByText("The address is shown once you have a place.")).toBeVisible();
  for (const tab of [page, second]) {
    if (tab === second) await tab.goto("/a/Game1abcde");
    await expect(tab.getByText(ADDRESS)).toHaveCount(0);
    await expect(tab.getByRole("link", { name: /Maps/ })).toHaveCount(0);
    await expect(tab.getByText(note)).toHaveCount(0);
    await expect(tab.getByText(profile.email)).toHaveCount(0);
    await expect(tab.getByRole("button", { name: "Leave" })).toHaveCount(0);
  }
  if (screenshots) await page.screenshot({ path: `${screenshots}/02-visitor.png`, fullPage: true });
});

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
  await mockBackend(page, VISITOR, { signedIn: false });
  await page.goto("/a/Game1abcde");
  await expect(page.getByRole("heading", { name: "Sign in to GatherX" })).toBeVisible();
  await expect(page).toHaveURL(/\/login\?next=%2Fa%2FGame1abcde$/);
});

test("a member sees the address and reaches the Maps link by keyboard", async ({ page }) => {
  await mockBackend(page, MEMBER);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/a/Game1abcde");
  await expect(title(page)).toBeVisible();
  await expect(page.getByText(ADDRESS)).toBeVisible();
  await expect(bar(page).getByText("You're in.")).toBeVisible();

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

const KEY = /^[A-Za-z0-9._:-]{1,128}$/;
const IMPRESSION = "00000000-0000-4000-8000-000000000070";
const failed = (status: number, code: string) => ({
  status,
  json: { error: { code, message: code } },
});

test(
  "a visitor joins from For You with the source, the impression and a key",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const world: World = { ...VISITOR, after: { ...MEMBER } };
    const sent = await mockBackend(page, world);
    await page.goto("/");
    await page
      .getByRole("region", { name: "Picked for you" })
      .getByRole("link", { name: /Doubles night/ })
      .click();
    await page.getByRole("button", { name: "Join activity" }).click();

    // A toast says so and takes no focus.
    const message = toast(page, "status", "You're in. See you there.");
    await expect(message).toBeVisible();
    await expect(message).not.toBeFocused();
    // The page shows the server's state after a refetch, never an optimistic one.
    await expect(page.getByText(ADDRESS)).toBeVisible();
    await expect(page.getByRole("button", { name: "Leave activity" })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ version: 1, source: "for_you", impression_id: IMPRESSION });
    expect(sent[0]?.key).toMatch(KEY);
    // The source never reaches the URL, so a shared link carries no impression.
    await expect(page).toHaveURL(/\/a\/Game1abcde$/);
  },
);

test("a typed link joins as `other`, and the waitlist shows how many wait", async ({ page }) => {
  const world: World = { role: "visitor", actions: ["join_waitlist"], confirmed: 8, waiting: 2 };
  world.answer = {
    status: 201,
    json: {
      id: RSVP_ID,
      activity_id: activity(world).id,
      status: "waitlisted",
      version: 1,
      queued_at: "2099-12-01T00:00:00Z",
      offer_expires_at: null,
    },
  };
  world.after = { role: "waitlisted", actions: ["leave"], rsvpStatus: "waitlisted", waiting: 3 };
  const sent = await mockBackend(page, world);
  await page.goto("/a/Game1abcde");
  await expect(page.getByText("0 spots left · 2 waiting")).toBeVisible();
  await page.getByRole("button", { name: "Join waitlist" }).click();
  await expect(toast(page, "status", "You're on the waitlist.")).toBeVisible();
  expect(sent[0]?.body).toEqual({ version: 1, source: "other", impression_id: null });
});

test("the waitlist shows its position, and leaving it asks nothing", async ({ page }) => {
  const world: World = {
    role: "waitlisted",
    actions: ["leave"],
    rsvpStatus: "waitlisted",
    position: 3,
    confirmed: 8,
    waiting: 3,
  };
  world.after = { ...VISITOR, actions: ["join_waitlist"], rsvpStatus: null, waiting: 2 };
  const sent = await mockBackend(page, world);
  await page.goto("/a/Game1abcde");
  await expect(bar(page).getByText("You're on the waitlist · #3")).toBeVisible();
  await page.getByRole("button", { name: "Leave waitlist" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(toast(page, "status", "You left the waitlist.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Join waitlist" })).toBeVisible();
  expect(sent).toEqual([
    { path: `/api/v1/rsvps/${RSVP_ID}/cancel`, body: { version: 2 }, key: null },
  ]);
});

test("a member leaves by keyboard: the dialog asks first and focus comes back", async ({
  page,
}) => {
  const world: World = { ...MEMBER, after: { ...VISITOR } };
  const sent = await mockBackend(page, world);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/a/Game1abcde");
  const leave = page.getByRole("button", { name: "Leave activity" });
  await leave.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Leave this activity?" });
  await expect(dialog).toBeVisible();
  // Only the consequences that exist today: the spot and the reminders.
  await expect(dialog).toContainText(
    "Your spot will be released and your activity reminders will be cancelled.",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(leave).toBeFocused();
  expect(sent).toHaveLength(0);

  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Leave activity" }).focus();
  await page.keyboard.press("Enter");
  await expect(toast(page, "status", "Your spot has been released.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Join activity" })).toBeVisible();
  expect(sent).toEqual([
    { path: `/api/v1/rsvps/${RSVP_ID}/cancel`, body: { version: 2 }, key: null },
  ]);
});

test("an offer counts down, and at zero says it ended and refetches", async ({ page }) => {
  const now = Date.now();
  await page.clock.install({ time: now });
  const world: World = {
    role: "offered",
    actions: ["accept_offer", "decline_offer"],
    rsvpStatus: "offered",
    offerUntil: new Date(now + 60_000).toISOString(),
  };
  await mockBackend(page, world);
  let reads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/activities/Game1abcde")) reads += 1;
  });
  await page.goto("/a/Game1abcde");
  await expect(page.getByRole("timer")).toHaveText(/^[01]:\d{2} left to accept$/);
  await expect(page.getByRole("button", { name: "Accept spot" })).toBeVisible();
  const before = reads;
  await page.clock.fastForward(60_000);
  // The server's expiry job has not run yet, so the refetch still says "offered": the page says
  // the offer ended and hides its buttons, and never guesses what happened next.
  await expect(page.getByText("This offer has ended. Checking your place…")).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole("button", { name: "Accept spot" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Decline spot" })).toHaveCount(0);
  await expect.poll(() => reads).toBeGreaterThan(before);
});

test("accepting an offer sends a key; declining asks first and says who gets it", async ({
  page,
}) => {
  const world: World = {
    role: "offered",
    actions: ["accept_offer", "decline_offer"],
    rsvpStatus: "offered",
    offerUntil: new Date(Date.now() + 3_600_000).toISOString(),
  };
  const sent = await mockBackend(page, world);
  await page.goto("/a/Game1abcde");
  const decline = page.getByRole("button", { name: "Decline spot" });
  await decline.click();
  const dialog = page.getByRole("dialog", { name: "Decline this spot?" });
  await expect(dialog).toContainText("The spot goes to the next person on the waitlist.");
  await dialog.getByRole("button", { name: "Keep the spot" }).click();
  await expect(decline).toBeFocused();
  await page.getByRole("button", { name: "Accept spot" }).click();
  await expect(toast(page, "status", "You're in. See you there.")).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ path: `/api/v1/rsvps/${RSVP_ID}/accept`, body: { version: 2 } });
  expect(sent[0]?.key).toMatch(KEY);
});

test("each error is its own alert toast, and focus stays on the button", async ({ page }) => {
  const world: World = { ...VISITOR };
  await mockBackend(page, world);
  const cases: [World, string, { status: number; json: unknown }, string][] = [
    [VISITOR, "Join activity", failed(409, "ACTIVITY_FULL"), "This activity just filled up."],
    [VISITOR, "Join activity", failed(409, "WAITLIST_FULL"), "The waitlist is full."],
    [
      VISITOR,
      "Join activity",
      failed(409, "RSVP_TIME_CONFLICT"),
      "You're already in another activity at this time.",
    ],
    [VISITOR, "Join activity", failed(409, "ACTIVITY_CANCELLED"), "This activity was cancelled."],
    [
      VISITOR,
      "Join activity",
      failed(403, "EMAIL_NOT_VERIFIED"),
      "Verify your email before joining.",
    ],
    [
      VISITOR,
      "Join activity",
      failed(409, "STALE_ACTIVITY_VERSION"),
      "This activity just changed. Check the details and try again.",
    ],
    [
      VISITOR,
      "Join activity",
      failed(403, "PERMISSION_DENIED"),
      "You can't do that for this activity.",
    ],
    [
      {
        role: "offered",
        actions: ["accept_offer"],
        rsvpStatus: "offered",
        offerUntil: "2099-12-19T11:00:00Z",
      },
      "Accept spot",
      failed(409, "OFFER_EXPIRED"),
      "This offer has ended.",
    ],
  ];
  for (const [state, button, answer, text] of cases) {
    Object.assign(world, { joinBlocked: null, rsvpStatus: null, offerUntil: null }, state, {
      answer,
    });
    await page.goto("/a/Game1abcde");
    const trigger = page.getByRole("button", { name: button, exact: true });
    await trigger.click();
    await expect(toast(page, "alert", text)).toBeVisible();
    await expect(trigger).toBeFocused();
  }
});

test("the host sees Manage; an unverified visitor gets the verify link", async ({ page }) => {
  const world: World = { role: "host", actions: ["manage"], rsvpStatus: "confirmed" };
  await mockBackend(page, world);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/a/Game1abcde");
  await expect(bar(page).getByText("You are hosting")).toBeVisible();
  await expect(bar(page).getByRole("link", { name: "Manage" })).toHaveAttribute(
    "href",
    "/a/Game1abcde/manage",
  );
  // The host's bar is part of the page body on phone, never fixed over it.
  expect(await bar(page).evaluate((el) => getComputedStyle(el).position)).not.toBe("fixed");

  Object.assign(world, {
    role: "visitor",
    actions: [],
    joinBlocked: "email_not_verified",
    rsvpStatus: null,
  });
  await page.reload();
  const footer = bar(page);
  await expect(footer.getByText("Verify your email to join")).toBeVisible();
  const verify = footer.getByRole("link", { name: "Verify your email" });
  await expect(verify).toHaveAttribute("href", "/verify-email");
  await verify.click();
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
});

test("registration closed, cancelled and full each say so, with no disabled button", async ({
  page,
}) => {
  const world: World = { ...VISITOR, actions: [], startsAt: "2000-01-01T12:00:00Z" };
  world.status = "published";
  await mockBackend(page, world);
  await page.goto("/a/Game1abcde");
  // Started, so registration has closed; "See other activities" goes to Explore.
  await expect(bar(page).getByText("Registration has closed")).toBeVisible();
  await expect(bar(page).getByRole("button")).toHaveCount(0);
  await bar(page).getByRole("link", { name: "See other activities" }).click();
  await expect(page).toHaveURL(/\/explore/);

  Object.assign(world, { startsAt: "2099-12-19T12:00:00Z", status: "cancelled" });
  await page.goto("/a/Game1abcde");
  await expect(bar(page).getByText("Activity cancelled")).toBeVisible();
  await expect(bar(page).getByRole("button")).toHaveCount(0);

  Object.assign(world, { status: "published", confirmed: 8, waiting: 4, actions: [] });
  Object.assign(world, { joinBlocked: "full" });
  await page.goto("/a/Game1abcde");
  await expect(bar(page).getByText("The waitlist is full too.")).toBeVisible();
  await expect(bar(page).getByRole("button")).toHaveCount(0);
});

test("the fee line: paid shows it after joining, free says no fee", async ({ page }) => {
  const world: World = { ...VISITOR };
  await mockBackend(page, world);
  await page.goto("/a/Game1abcde");
  await expect(page.getByText("Payment details appear after you join.")).toBeVisible();
  Object.assign(world, { fee: 0 });
  await page.reload();
  await expect(page.getByText("No participation fee.")).toBeVisible();
  await expect(bar(page).getByText("Free", { exact: true })).toBeVisible();
});

test("the 375px RSVP bar sits in one row and leaves the final fact clear", async ({ page }) => {
  await mockBackend(page, VISITOR);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/a/Game1abcde");

  const summary = bar(page).getByText("5 spots left", { exact: false });
  const join = bar(page).getByRole("button", { name: "Join activity" });
  await expect(join).toBeVisible();
  const summaryBox = (await summary.boundingBox())!;
  const buttonBox = (await join.boundingBox())!;
  expect(summaryBox.x + summaryBox.width).toBeLessThan(buttonBox.x);
  expect(summaryBox.y).toBeLessThan(buttonBox.y + buttonBox.height);
  expect(summaryBox.y + summaryBox.height).toBeGreaterThan(buttonBox.y);

  const actualBar = (await bar(page).boundingBox())!;
  const nav = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
  expect(actualBar.y + actualBar.height).toBeLessThanOrEqual(nav.y);
  await expectFinalFactAboveBar(page);
});

async function expectFinalFactAboveBar(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastFact = page
    .getByRole("region", { name: "Spots and price" })
    .getByText("5 spots left", { exact: true });
  const box = (await lastFact.boundingBox())!;
  const actualBar = (await bar(page).boundingBox())!;
  const header = (await page.getByRole("banner").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(box.y + box.height).toBeLessThanOrEqual(actualBar.y);
}

const OFFERED: World = {
  role: "offered",
  actions: ["accept_offer", "decline_offer"],
  rsvpStatus: "offered",
  offerUntil: "2099-12-19T11:00:00Z",
};

test("the two offer actions wrap and the last fact still scrolls above the bar", async ({
  page,
}) => {
  await mockBackend(page, OFFERED);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/a/Game1abcde");
  const summary = bar(page).getByText("A spot is yours to claim", { exact: true });
  const accept = bar(page).getByRole("button", { name: "Accept spot" });
  await expect(accept).toBeVisible();
  const summaryBox = (await summary.boundingBox())!;
  expect((await accept.boundingBox())!.y).toBeGreaterThan(summaryBox.y + summaryBox.height);
  await expectFinalFactAboveBar(page);
});

/** English review screenshots for PR 6, only when LEVEL_SCREENSHOTS names a folder. */
async function levelShot(page: Page, name: string) {
  const folder = process.env.LEVEL_SCREENSHOTS;
  if (!folder) return;
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({
    path: path.join(folder, `${width}-${name}.png`),
    animations: "disabled",
  });
}

for (const width of [390, 1440]) {
  test(`at ${width}px a level-asking category asks the level, notes a mismatch and never blocks`, async ({
    page,
  }) => {
    const world: World = {
      ...VISITOR,
      asksLevel: true,
      level: "intermediate",
      lastLevel: "beginner",
      after: { ...MEMBER, rsvpLevel: "advanced" },
    };
    const sent = await mockBackend(page, world);
    await page.setViewportSize({ width, height: 900 });
    // The card shows the activity's level as text (the gold badge comes in U1).
    await page.goto("/");
    const card = page
      .getByRole("region", { name: "Picked for you" })
      .getByRole("link", { name: /Doubles night/ });
    await expect(card).toContainText("Intermediate");
    await levelShot(page, "activity-card");
    await page.goto("/a/Game1abcde");
    await expect(page.getByText("Intermediate", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Join activity" }).click();
    const dialog = page.getByRole("dialog", { name: "Your level" });
    await expect(dialog.getByText("This activity:")).toHaveText("This activity: Intermediate");
    // Pre-filled with the last level in the category; a different one is noted, not blocked.
    await expect(dialog.getByRole("radio", { name: "Beginner" })).toBeChecked();
    await dialog.getByRole("radio", { name: "Intermediate" }).check();
    await expect(dialog.getByText(/A different level is fine/)).toBeHidden();
    await levelShot(page, "join-level");
    await dialog.getByRole("radio", { name: "Advanced" }).check();
    await expect(
      dialog.getByText(
        "The host set this activity to Intermediate. A different level is fine: you can still take part.",
      ),
    ).toBeVisible();
    await levelShot(page, "level-mismatch");
    await dialog.getByRole("button", { name: "Join activity" }).click();
    await expect(toast(page, "status", "You're in. See you there.")).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({
      version: 1,
      source: "other",
      impression_id: null,
      level: "advanced",
    });
    await expect(bar(page).getByText("Your level: Advanced")).toBeVisible();

    // Changed until the start, with no key and nothing else sent.
    world.after = { rsvpLevel: "intermediate" };
    await page.getByRole("button", { name: "Change level" }).click();
    const change = page.getByRole("dialog", { name: "Change your level" });
    await expect(change.getByRole("radio", { name: "Advanced" })).toBeChecked();
    await change.getByRole("radio", { name: "Intermediate" }).check();
    await change.getByRole("button", { name: "Save level" }).click();
    await expect(toast(page, "status", "Your level is saved.")).toBeVisible();
    expect(sent[1]).toEqual({
      path: `/api/v1/rsvps/${RSVP_ID}/level`,
      body: { level: "intermediate" },
      key: null,
    });
    await expect(bar(page).getByText("Your level: Intermediate")).toBeVisible();
    await expect(page.getByRole("button", { name: "Change level" })).toBeFocused();
  });
}

async function expectNoAxeViolations(page: Page) {
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
}

// Two tests, not one: a full accessibility scan is slow, and all eight in one test came too close to
// the time limit.
for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`a member's activity page has no axe violations at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      const world: World = { ...MEMBER };
      await mockBackend(page, world);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });

      // Member, then the leave dialog open.
      await page.goto("/a/Game1abcde");
      await expect(title(page)).toBeVisible();
      await expect(bar(page).getByText("You're in.")).toBeVisible();
      await expectNoAxeViolations(page);
      await page.getByRole("button", { name: "Leave activity" }).click();
      await expect(page.getByRole("dialog", { name: "Leave this activity?" })).toBeVisible();
      await expectNoAxeViolations(page);

      // PR 6: a member's own level, then the change dialog with a mismatch note.
      Object.assign(world, { asksLevel: true, level: "intermediate", rsvpLevel: "beginner" });
      await page.reload();
      await expect(bar(page).getByText("Your level: Beginner")).toBeVisible();
      await expectNoAxeViolations(page);
      await page.getByRole("button", { name: "Change level" }).click();
      await expect(page.getByRole("dialog", { name: "Change your level" })).toBeVisible();
      await expect(page.getByText(/A different level is fine/)).toBeVisible();
      await expectNoAxeViolations(page);
    });

    test(`the activity page has no axe violations for an offer, the waitlist, the host and a failed join at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      const world: World = { ...OFFERED };
      await mockBackend(page, world);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });

      // An offer with its countdown.
      await page.goto("/a/Game1abcde");
      await expect(title(page)).toBeVisible();
      await expect(page.getByRole("button", { name: "Accept spot" })).toBeVisible();
      await expectNoAxeViolations(page);

      // The waitlist with its position.
      Object.assign(world, {
        role: "waitlisted",
        actions: ["leave"],
        rsvpStatus: "waitlisted",
        position: 2,
      });
      await page.reload();
      await expect(page.getByRole("button", { name: "Leave waitlist" })).toBeVisible();
      await expectNoAxeViolations(page);

      // The host: a bar with no buttons.
      Object.assign(world, {
        role: "host",
        actions: ["manage"],
        rsvpStatus: "confirmed",
        position: null,
      });
      await page.reload();
      await expect(bar(page).getByText("You are hosting")).toBeVisible();
      await expectNoAxeViolations(page);

      // A visitor after a failed join: an alert toast, focus stays on the button.
      Object.assign(world, VISITOR, { rsvpStatus: null, answer: failed(409, "ACTIVITY_FULL") });
      await page.reload();
      await page.getByRole("button", { name: "Join activity" }).click();
      await expect(toast(page, "alert", "This activity just filled up.")).toBeVisible();
      await expectNoAxeViolations(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    });
  }
}

test("the activity card and detail use the same API capacity including the host seat", async ({
  page,
}) => {
  const world: World = { role: "host", actions: ["manage"], rsvpStatus: "confirmed", confirmed: 3 };
  await mockBackend(page, world);
  await page.goto("/explore");
  const card = page.getByRole("link", { name: /Doubles night, intermediate/ });
  await expect(card).toContainText("3/8 joined");
  await card.click();
  const summary = page.getByRole("region", { name: "Activity at a glance" });
  await expect(summary.getByText("3/8", { exact: true })).toBeVisible();
  await expect(page.getByText("Needs 1 more to go ahead")).toBeVisible();
});

test("the minimum headcount warning disappears at the scheduled start", async ({ page }) => {
  const startsAt = "2099-12-19T12:00:00Z";
  await page.clock.install({ time: new Date("2099-12-19T11:55:00Z") });
  await mockBackend(page, { ...VISITOR, confirmed: 3, startsAt });

  await page.goto("/a/Game1abcde");
  const warning = page.getByText("Needs 1 more to go ahead");
  await expect(warning).toBeVisible();

  await page.clock.fastForward(5 * 60_000);
  await expect(warning).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Activity at a glance" })).toContainText("3/8");
});

test("realtime reconnects quietly and focus still refreshes while disconnected", async ({
  page,
}) => {
  const world = { ...MEMBER };
  await mockBackend(page, world);
  const sockets: WebSocketRoute[] = [];
  const ticketLog: string[] = [];
  let releaseRetry: () => void = () => {};
  const retryGate = new Promise<void>((resolve) => {
    releaseRetry = resolve;
  });
  await page.route("**/api/v1/users/me/settings", async (route) => {
    // Leave the focus retry pending while the activity refreshes and the socket reconnects.
    if (ticketLog.length === 2) await retryGate;
    await route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } });
  });
  await page.route("**/api/v1/ws-tickets", async (route) => {
    const ticket = "one-use-" + (ticketLog.length + 1);
    ticketLog.push(ticket);
    if (ticketLog.length === 2) await retryGate;
    await route.fulfill({ status: 201, json: { ticket, expires_in: 30 } });
  });
  await page.routeWebSocket("**/ws/me?ticket=*", (ws) => {
    sockets.push(ws);
    ws.onMessage((frame) => {
      if (frame === "ping") ws.send(JSON.stringify({ type: "pong" }));
    });
  });
  await page.goto("/a/Game1abcde");
  await expect(page.getByText(ADDRESS)).toBeVisible();
  await expect.poll(() => sockets.length).toBe(1);
  const summary = page.getByRole("region", { name: "Activity at a glance" });
  await expect(summary.getByText("3/8", { exact: true })).toBeVisible();
  await expect(page.getByText("Needs 1 more to go ahead")).toBeVisible();

  for (const confirmed of [4, 3]) {
    world.confirmed = confirmed;
    sockets[0].send(
      JSON.stringify({
        event_version: 1,
        event_id: "count-" + confirmed,
        activity_id: activity(world).id,
        event_type: "activity.updated",
        payload: { activity_id: activity(world).id },
      }),
    );
    await expect(summary.getByText(confirmed + "/8", { exact: true })).toBeVisible();
    await expect(page.getByText("Needs 1 more to go ahead")).toHaveCount(confirmed === 4 ? 0 : 1);
  }
  await sockets[0].close({ code: 1013 });
  await expect.poll(() => ticketLog.length).toBe(2);
  const focused = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/activities/Game1abcde") && response.ok(),
  );
  const preferencesRetry = page.waitForRequest("**/api/v1/users/me/settings");
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await focused;
  await preferencesRetry;
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText(ADDRESS)).toBeVisible();

  releaseRetry();
  await expect.poll(() => sockets.length).toBe(2);
  expect(new URL(sockets[1].url()).searchParams.get("ticket")).toBe("one-use-2");

  Object.assign(world, VISITOR, { rsvpStatus: null });
  sockets[1].send(
    JSON.stringify({
      event_version: 1,
      event_id: "seat-lost",
      activity_id: activity(world).id,
      event_type: "activity.access_changed",
      payload: { activity_id: activity(world).id },
    }),
  );
  await expect(page.getByText(ADDRESS)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Join activity" })).toBeVisible();
});

/*
 * The offer email's link (T-W5.01, ADR 0022): /a/<slug>?offer=1. Signing in comes first and brings
 * the person back to the same page; the page shows a card to the account that holds the offer and
 * one generic notice to everyone else; only the button accepts.
 */
const offerCard = (page: Page) =>
  page.getByRole("region", { name: "A spot is being held for you" });
const offerGeneric = (page: Page) => page.getByRole("region", { name: "About this link" });

test(
  "an offer link signs in first, returns to the same page, and accepts nothing until the button",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const sent = await mockBackend(page, OFFERED);
    let signedIn = false;
    await page.route("**/api/v1/users/me", (route) =>
      signedIn
        ? route.fulfill({ json: profile })
        : route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } }),
    );
    await page.route("**/api/v1/auth/login", (route) => {
      signedIn = true;
      return route.fulfill({ status: 204 });
    });
    await page.goto("/a/Game1abcde?offer=1");
    await expect(page).toHaveURL(/\/login\?next=%2Fa%2FGame1abcde%3Foffer%3D1$/);
    await page.getByLabel("Email or username").fill("ada@example.com");
    await page.getByLabel("Password").fill("correct horse battery");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect(page).toHaveURL(/\/a\/Game1abcde\?offer=1$/);
    await expect(offerCard(page)).toBeVisible();
    await expect(offerCard(page)).toContainText("Reserved until");
    await page.waitForTimeout(500);
    expect(sent).toHaveLength(0);

    await offerCard(page).getByRole("button", { name: "Accept spot" }).click();
    // Both the toast and the card's own line say it (one is gone once the other is read).
    await expect(toast(page, "status", "You're in. See you there.").first()).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.path).toBe(`/api/v1/rsvps/${RSVP_ID}/accept`);
    expect(sent[0]?.key).toBeTruthy();
  },
);

test("an offer link opened by another account, or with nothing to accept, says one thing", async ({
  page,
}) => {
  const world: World = { ...MEMBER };
  const sent = await mockBackend(page, world);
  const texts: (string | null)[] = [];
  const cases: World[] = [
    MEMBER,
    VISITOR,
    { role: "waitlisted", actions: ["leave"], rsvpStatus: "waitlisted", position: 2 },
    { role: "host", actions: ["manage"], rsvpStatus: "confirmed" },
    { ...OFFERED, status: "cancelled" },
  ];
  for (const next of cases) {
    for (const key of Object.keys(world)) delete (world as Record<string, unknown>)[key];
    Object.assign(world, next);
    await page.goto("/a/Game1abcde?offer=1");
    await expect(offerGeneric(page)).toBeVisible();
    await expect(offerCard(page)).toHaveCount(0);
    await expect(offerGeneric(page).getByRole("button")).toHaveCount(0);
    texts.push(await offerGeneric(page).textContent());
  }
  expect(new Set(texts).size).toBe(1);
  expect(sent).toHaveLength(0);
});

for (const width of [390, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the offer link page has no axe violations at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      const world: World = { ...OFFERED };
      await mockBackend(page, world);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      const axe = async () => {
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
      };
      await page.goto("/a/Game1abcde?offer=1");
      await expect(offerCard(page)).toBeVisible();
      await axe();
      await offerCard(page).getByRole("button", { name: "Accept spot" }).click();
      await expect(
        offerCard(page).or(page.getByText("You're in. See you there.").first()),
      ).toBeVisible();
      Object.assign(world, VISITOR, { rsvpStatus: null });
      await page.goto("/a/Game1abcde?offer=1");
      await expect(offerGeneric(page)).toBeVisible();
      await axe();
    });
  }
}

/*
 * Offer-link screenshots (SCREENSHOTS=1), phone 390 and desktop 1440 px, light and dark, in all
 * three languages: the card, the card after Accept, and the generic notice. Files go to
 * frontend/web/screenshots/<short commit hash>/offer-link-<locale>-<size>-<scheme>-<n>-<name>.png.
 */
for (const locale of ["en", "zh-CN", "ms"] as const) {
  test.describe(`offer link screenshots ${locale}`, () => {
    test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");
    test.use({ locale });
    const words = {
      en: { accept: "Accept spot", card: "A spot is being held for you" },
      "zh-CN": { accept: "确认参加", card: "有一个名额为你保留" },
      ms: { accept: "Terima tempat", card: "Satu tempat disimpan untuk anda" },
    }[locale];
    for (const [name, viewport] of [
      ["phone", { width: 390, height: 844 }],
      ["desktop", { width: 1440, height: 900 }],
    ] as const) {
      for (const scheme of ["light", "dark"] as const) {
        test(`${name} ${scheme}`, async ({ page }) => {
          const { execSync } = await import("node:child_process");
          const path = await import("node:path");
          const commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
          const dir = path.join(import.meta.dirname, "..", "screenshots", commit);
          const shot = (label: string) =>
            page.screenshot({
              path: path.join(dir, `offer-link-${locale}-${name}-${scheme}-${label}.png`),
            });
          const world: World = { ...OFFERED, offerUntil: "2099-12-19T11:00:00Z" };
          await page.setViewportSize(viewport);
          await page.emulateMedia({ colorScheme: scheme });
          await mockBackend(page, world);
          await page.route("**/api/v1/users/me/settings", (route) =>
            route.fulfill({ json: { locale, theme: "system", email_notifications: true } }),
          );
          await page.goto("/a/Game1abcde?offer=1");
          await expect(page.getByRole("region", { name: words.card })).toBeVisible();
          await page.waitForTimeout(400);
          await shot("1-offer-card");
          await page
            .getByRole("region", { name: words.card })
            .getByRole("button", { name: words.accept })
            .click();
          await page.waitForTimeout(600);
          await shot("2-accepted");
          // Another account (here: one with no offer) gets the generic notice.
          Object.assign(world, VISITOR, { rsvpStatus: null });
          await page.goto("/a/Game1abcde?offer=1");
          await page.waitForTimeout(600);
          await shot("3-generic-notice");
        });
      }
    }
  });
}

test("a confirmed member can update this booking's reminders", async ({ page }) => {
  await mockBackend(page, MEMBER);
  let selected = [30];
  let fail = true;
  await page.route("**/api/v1/users/me/rsvps?activity_id=*", (route) =>
    route.fulfill({
      json: { items: [{ id: RSVP_ID, reminder_offsets: selected }], next_cursor: null },
    }),
  );
  await page.route("**/api/v1/rsvps/*/reminders", (route) => {
    expect(route.request().method()).toBe("PUT");
    if (fail) return route.fulfill({ status: 503 });
    selected = (route.request().postDataJSON() as { offsets: number[] }).offsets;
    return route.fulfill({ json: { offsets: selected } });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/a/Game1abcde");
  await page.getByText("Your reminders", { exact: true }).click();
  const thirty = page.getByRole("checkbox", { name: "30 minutes before" });
  const sixty = page.getByRole("checkbox", { name: "60 minutes before" });
  await expect(thirty).toBeChecked();
  await sixty.click();
  await expect(page.getByRole("alert")).toHaveText("Could not save your reminders. Try again.");
  await expect(sixty).not.toBeChecked();

  fail = false;
  await sixty.click();
  await expect(sixty).toBeChecked();
  expect(selected).toEqual([30, 60]);
  await page.reload();
  await page.getByText("Your reminders", { exact: true }).click();
  await expect(sixty).toBeChecked();

  await waitForFiniteAnimations(page);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((violation) => violation.id)).toEqual([]);
});

/*
 * A host who keeps their name private (T-W6.01): the page says so instead of naming them, and
 * stays accessible. Screenshots (SCREENSHOTS=1): phone 390 and desktop 1440 px, light and dark,
 * in all three languages, to frontend/web/screenshots/<short commit hash>/host-hidden-*.png.
 */
for (const locale of ["en", "zh-CN", "ms"] as const) {
  test.describe(`private host ${locale}`, () => {
    test.use({ locale });
    const words = {
      en: "Host (name kept private)",
      "zh-CN": "发起人（名字未公开）",
      ms: "Penganjur (nama tidak didedahkan)",
    }[locale];
    for (const [name, viewport] of [
      ["phone", { width: 390, height: 844 }],
      ["desktop", { width: 1440, height: 900 }],
    ] as const) {
      for (const scheme of ["light", "dark"] as const) {
        test(`${name} ${scheme}`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await page.emulateMedia({ colorScheme: scheme });
          await mockBackend(page, { ...VISITOR, hostHidden: true });
          await page.route("**/api/v1/users/me/settings", (route) =>
            route.fulfill({ json: { locale, theme: "system", email_notifications: true } }),
          );
          await page.goto("/a/Game1abcde");
          await expect(page.getByText(words)).toBeVisible();
          await expect(page.getByText("Mei Ling")).toHaveCount(0);
          await waitForFiniteAnimations(page);
          const results = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
          expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
          if (process.env.SCREENSHOTS === "1") {
            const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
              encoding: "utf8",
            }).trim();
            await page.waitForTimeout(400);
            await page.screenshot({
              path: path.join(
                import.meta.dirname,
                "..",
                "screenshots",
                commit,
                `host-hidden-${locale}-${name}-${scheme}.png`,
              ),
            });
          }
        });
      }
    }
  });
}
