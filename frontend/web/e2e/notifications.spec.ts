import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type WebSocketRoute,
} from "@playwright/test";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";

/*
 * Notification center, bell and offer pop-up (T-W5.02) with a mocked backend and socket. The
 * browser runs in New York; every time shown must be Malaysia time. Dates are fixed in the past so
 * "today" never depends on the clock; open offers end in 2099.
 */
test.use({ timezoneId: "America/New_York" });

const VIEWER = "00000000-0000-4000-8000-000000000001";
const AREA = "00000000-0000-4000-8000-000000000020";
const DOUBLES = "00000000-0000-4000-8000-000000000101";
const HIKE = "00000000-0000-4000-8000-000000000102";
const BOARD = "00000000-0000-4000-8000-000000000103";
const FUTSAL = "00000000-0000-4000-8000-000000000104";
const OFFER_RSVP = "00000000-0000-4000-8000-000000000201";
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

type Item = {
  id: string;
  kind: string;
  created_at: string;
  read_at: string | null;
  activity: { id: string; public_slug: string; title: string; starts_at: string; status: string };
  offer: { rsvp_id: string; version: number; expires_at: string } | null;
};
let counter = 0;
const id = () => `00000000-0000-4000-9000-${String(++counter).padStart(12, "0")}`;
const ACTIVITIES = {
  doubles: { id: DOUBLES, public_slug: "Game1abcde", title: "Doubles night" },
  hike: { id: HIKE, public_slug: "Hike1abcde", title: "Sunday hike" },
  board: { id: BOARD, public_slug: "Board1abcd", title: "Board games" },
  futsal: { id: FUTSAL, public_slug: "Futsal1abc", title: "Futsal" },
};
function item(
  kind: string,
  on: keyof typeof ACTIVITIES,
  over: Partial<Pick<Item, "read_at" | "offer" | "created_at">> = {},
): Item {
  return {
    id: id(),
    kind,
    created_at: "2026-12-11T03:00:00Z",
    read_at: null,
    activity: {
      ...ACTIVITIES[on],
      starts_at: "2026-12-20T10:00:00Z",
      status: kind === "activity_cancelled" ? "cancelled" : "published",
    },
    offer: null,
    ...over,
  };
}
const OPEN_OFFER = { rsvp_id: OFFER_RSVP, version: 2, expires_at: "2099-12-20T09:00:00Z" };

/** Everything the mocked server knows; a test changes it and the next request shows it. */
interface World {
  items: Item[];
  rsvps: Record<string, unknown>[];
  listRequests: number;
  rsvpRequests: number;
  opened: string[];
  readAll: number;
  accepts: { path: string; version: number }[];
}

function newWorld(over: Partial<World> = {}): World {
  return {
    items: [
      item("rsvp_offer", "hike", { offer: OPEN_OFFER, created_at: "2026-12-12T02:00:00Z" }),
      item("t24_standard", "doubles", { created_at: "2026-12-12T01:00:00Z" }),
      item("rsvp_offer", "board", { read_at: "2026-12-11T05:00:00Z" }),
      item("rsvp_confirmed", "doubles", { read_at: "2026-12-10T05:00:00Z" }),
      item("activity_cancelled", "futsal", {
        read_at: "2026-12-10T04:00:00Z",
        created_at: "2026-12-10T03:00:00Z",
      }),
    ],
    rsvps: [],
    listRequests: 0,
    rsvpRequests: 0,
    opened: [],
    readAll: 0,
    accepts: [],
    ...over,
  };
}

function offeredRsvp(version = 2) {
  return {
    id: OFFER_RSVP,
    activity_id: HIKE,
    status: "offered",
    version,
    queued_at: "2026-12-01T00:00:00Z",
    offer_expires_at: "2099-12-20T09:00:00Z",
    activity_title: "Sunday hike",
    activity_starts_at: "2026-12-20T10:00:00Z",
  };
}

const unreadCount = (world: World) => world.items.filter((row) => row.read_at === null).length;

async function mock(target: Page | BrowserContext, world: World) {
  await target.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await target.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await target.route("**/api/v1/users/me", (route) => route.fulfill({ json: profile }));
  await target.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale: null, theme: "system" } }),
  );
  await target.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: [] } }));
  await target.route("**/api/v1/categories", (route) => route.fulfill({ json: { items: [] } }));
  await target.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [], is_default: true } }),
  );
  await target.route("**/api/v1/recommendations?*", (route) =>
    route.fulfill({ json: { items: [], snapshot_id: null } }),
  );
  await target.route("**/api/v1/chats*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await target.route("**/api/v1/users/me/rsvps?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("upcoming") === "true" && query.get("limit") === "100") world.rsvpRequests += 1;
    return route.fulfill({ json: { items: world.rsvps, next_cursor: null } });
  });
  await target.route("**/api/v1/notifications?*", (route) => {
    world.listRequests += 1;
    const query = new URL(route.request().url()).searchParams;
    const limit = Number(query.get("limit") ?? 20);
    const cursor = query.get("cursor");
    const source =
      query.get("reminders_only") === "true"
        ? world.items.filter((row) =>
            ["t24_standard", "t2_standard", "user_reminder"].includes(row.kind),
          )
        : world.items;
    const start = cursor ? source.findIndex((row) => row.id === cursor) + 1 : 0;
    const items = source.slice(start, start + limit);
    const more = start + limit < source.length;
    return route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: {
        items,
        next_cursor: more ? (items.at(-1)?.id ?? null) : null,
        unread_count: unreadCount(world),
      },
    });
  });
  await target.route("**/api/v1/notifications/read-all", (route) => {
    world.readAll += 1;
    for (const row of world.items) row.read_at ??= "2026-12-12T06:00:00Z";
    return route.fulfill({ json: { unread_count: 0 } });
  });
  await target.route("**/api/v1/notifications/*/opened", (route) => {
    const rowId = new URL(route.request().url()).pathname.split("/").at(-2) ?? "";
    world.opened.push(rowId);
    const row = world.items.find((entry) => entry.id === rowId);
    if (row) row.read_at ??= "2026-12-12T06:00:00Z";
    return route.fulfill({ status: 204 });
  });
  await target.route("**/api/v1/rsvps/*/accept", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    world.accepts.push({ path, version: (request.postDataJSON() as { version: number }).version });
    for (const row of world.items) if (row.offer?.rsvp_id === OFFER_RSVP) row.offer = null;
    world.rsvps = world.rsvps.map((rsvp) => ({ ...rsvp, status: "confirmed" }));
    return route.fulfill({
      json: {
        id: OFFER_RSVP,
        activity_id: HIKE,
        status: "confirmed",
        version: 3,
        queued_at: "2026-12-01T00:00:00Z",
        offer_expires_at: null,
      },
    });
  });
}

async function socket(target: Page | BrowserContext): Promise<WebSocketRoute[]> {
  const sockets: WebSocketRoute[] = [];
  await target.route("**/api/v1/ws-tickets", (route) =>
    route.fulfill({ status: 201, json: { ticket: "one-use", expires_in: 30 } }),
  );
  await target.routeWebSocket("**/ws/me?ticket=*", (ws) => {
    sockets.push(ws);
    ws.onMessage((frame) => {
      if (frame === "ping") ws.send(JSON.stringify({ type: "pong" }));
    });
  });
  return sockets;
}

/** What `/ws/me` sends for a new in-app row: ids only, never the content. */
function created(ws: WebSocketRoute | undefined, row: Item) {
  ws?.send(
    JSON.stringify({
      event_version: 1,
      event_id: `event-${row.id}`,
      activity_id: row.activity.id,
      occurred_at: row.created_at,
      event_type: "notification.created",
      payload: { activity_id: row.activity.id, notification_id: row.id, user_id: VIEWER },
    }),
  );
}

const bell = (page: Page) => page.getByRole("link", { name: /^Notifications/ }).first();
const status = (page: Page) => page.getByRole("main").getByRole("status").first();

test.describe("notification center", () => {
  test("the Reminders tab keeps its URL and loads older filtered results", async ({ page }) => {
    const world = newWorld({
      items: [
        item("activity_cancelled", "futsal"),
        ...Array.from({ length: 20 }, () => item("t2_standard", "doubles")),
        item("user_reminder", "hike"),
      ],
    });
    await mock(page, world);
    await page.goto("/notifications");
    await page.getByRole("tab", { name: "Reminders" }).click();
    await expect(page).toHaveURL(/tab=reminders/);
    await expect(page.getByText("Doubles night starts in about 2 hours.")).toHaveCount(20);
    await expect(page.getByText("Futsal was cancelled.")).toHaveCount(0);
    await expect(status(page)).toHaveText("22 unread");
    await page.getByRole("button", { name: "Show older notifications" }).click();
    await expect(page.getByText("Your reminder for Sunday hike")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("tab", { name: "Reminders" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByText("Futsal was cancelled.")).toHaveCount(0);
  });

  test(
    "the bell shows the unread count, and the list is still there after a refresh",
    { tag: "@pr-smoke" },
    async ({ page }) => {
      const world = newWorld();
      await mock(page, world);
      await page.goto("/");
      await expect(bell(page)).toContainText("2 unread", { timeout: 10_000 });
      await bell(page).click();
      await expect(page).toHaveURL(/\/notifications$/);
      await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
      await expect(status(page)).toHaveText("2 unread");
      await expect(page.getByText("A spot opened up for you in Sunday hike.")).toBeVisible();
      await expect(page.getByText("Doubles night starts in about a day.")).toBeVisible();
      await expect(page.getByText("Futsal was cancelled.")).toBeVisible();
      // Times are Malaysia time: 10:00 UTC is 18:00 in Kuala Lumpur.
      await expect(page.getByText("Starts 20 Dec 2026, 18:00").first()).toBeVisible();
      await page.reload();
      await expect(page.getByText("A spot opened up for you in Sunday hike.")).toBeVisible();
      await expect(status(page)).toHaveText("2 unread");
    },
  );

  test("opening a row marks it read and goes to the activity; an offer opens the offer card", async ({
    page,
  }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/notifications");
    const reminder = page.getByRole("link", { name: /Doubles night starts in about a day/ });
    await expect(reminder).toContainText("Unread");
    await reminder.click();
    await expect(page).toHaveURL(/\/a\/Game1abcde$/);
    await expect.poll(() => world.opened).toEqual([world.items[1]?.id]);

    await page.goto("/notifications");
    await page.getByRole("link", { name: /A spot opened up for you in Sunday hike/ }).click();
    await expect(page).toHaveURL(/\/a\/Hike1abcde\?offer=1$/);
    await expect.poll(() => world.opened).toHaveLength(2);
  });

  for (const width of [375, 1440]) {
    for (const scheme of ["light", "dark"] as const) {
      test(`the reminders to confirm who came open the attendance at ${width}px in ${scheme}`, async ({
        page,
      }) => {
        const world = newWorld({
          items: [
            item("verify_last_call", "doubles", { created_at: "2026-12-21T08:00:00Z" }),
            item("verify_reminder", "doubles", { read_at: "2026-12-20T13:00:00Z" }),
          ],
        });
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await mock(page, world);
        await page.goto("/notifications");
        const last = page.getByRole("link", { name: /Last call: confirm who came to Doubles/ });
        await expect(last).toBeVisible();
        await expect(page.getByText("Doubles night has ended. Please confirm who")).toBeVisible();
        // The activity is over, so the row does not say that it starts.
        await expect(page.getByRole("main").getByText(/^Starts/)).toHaveCount(0);
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(results.violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        const shots = process.env.HOST_WARNING_SCREENSHOTS;
        if (shots)
          await page.screenshot({
            path: `${shots}/${width}-${scheme}-reminders.png`,
            animations: "disabled",
          });
        await last.click();
        await expect(page).toHaveURL(/\/a\/Game1abcde\/manage\?tab=attendance$/);
        await expect.poll(() => world.opened).toEqual([world.items[0]?.id]);
      });
    }
  }

  test("All and Unread, and mark all as read", async ({ page }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/notifications");
    await expect(page.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Unread" }).click();
    await expect(page).toHaveURL(/\?tab=unread$/);
    const rows = page.getByRole("tabpanel").getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(status(page)).toHaveText("You're all caught up");
    expect(world.readAll).toBe(1);
    await expect(page.getByRole("heading", { name: "No unread notifications" })).toBeVisible();
    await expect(bell(page)).not.toContainText("unread");
    await page.getByRole("tab", { name: "All" }).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(rows).toHaveCount(5);
  });

  test("an open offer can be accepted from its row; an ended one says so", async ({ page }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/notifications");
    const open = page.getByRole("listitem").filter({ hasText: "Sunday hike" });
    await expect(open).toContainText("Held for you until 20 Dec 2099, 17:00");
    const ended = page.getByRole("listitem").filter({ hasText: "Board games" });
    await expect(ended).toContainText("This offer is no longer open.");
    await expect(ended.getByRole("button")).toHaveCount(0);
    await open.getByRole("button", { name: "Accept" }).click();
    await expect
      .poll(() => world.accepts)
      .toEqual([{ path: `/api/v1/rsvps/${OFFER_RSVP}/accept`, version: 2 }]);
    await expect(open.getByRole("status")).toHaveText("You're in. See you there.");
    await expect(open.getByRole("button", { name: "Accept" })).toHaveCount(0);
  });

  test("an empty list says what will show up here", async ({ page }) => {
    await mock(page, newWorld({ items: [] }));
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: "Nothing here yet" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Find an activity" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark all as read" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

test.describe("live updates", () => {
  test("notification.created updates the bell and the open list", async ({ page }) => {
    const world = newWorld();
    await mock(page, world);
    const sockets = await socket(page);
    await page.goto("/notifications");
    await expect(bell(page)).toContainText("2 unread", { timeout: 10_000 });
    await expect.poll(() => sockets.length, { timeout: 10_000 }).toBe(1);
    const row = item("venue_changed", "doubles", { created_at: "2026-12-12T03:00:00Z" });
    world.items.unshift(row);
    created(sockets[0], row);
    await expect(page.getByText("The place for Doubles night changed.")).toBeVisible();
    await expect(bell(page)).toContainText("3 unread");
    await expect(status(page)).toHaveText("3 unread");
  });

  test("what arrived while the socket was down shows after it reconnects, with the count", async ({
    page,
  }) => {
    const world = newWorld();
    await mock(page, world);
    const sockets = await socket(page);
    await page.goto("/notifications");
    await expect.poll(() => sockets.length, { timeout: 10_000 }).toBe(1);
    await expect(bell(page)).toContainText("2 unread");
    // The connection drops; a notification is created meanwhile and its event is lost.
    const row = item("rsvp_changed", "futsal", { created_at: "2026-12-12T04:00:00Z" });
    await sockets[0]?.close();
    world.items.unshift(row);
    await expect.poll(() => sockets.length, { timeout: 15_000 }).toBe(2);
    await expect(page.getByText("The schedule for Futsal changed.")).toBeVisible();
    await expect(bell(page)).toContainText("3 unread");
  });

  test("two browsers agree on what is read once the other one is looked at", async ({
    context,
  }) => {
    const world = newWorld();
    await mock(context, world);
    const first = await context.newPage();
    const second = await context.newPage();
    await first.goto("/notifications");
    await expect(status(first)).toHaveText("2 unread");
    await second.goto("/notifications");
    await second.getByRole("button", { name: "Mark all as read" }).click();
    await expect(status(second)).toHaveText("You're all caught up");
    // The first one is looked at again (focus), and reads the list again.
    await first.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(status(first)).toHaveText("You're all caught up");
    await expect(bell(first)).not.toContainText("unread");
  });
});

test.describe("offer pop-up", () => {
  test("shows an open offer once per session, and a new offer opens it again", async ({ page }) => {
    const world = newWorld({ rsvps: [offeredRsvp()] });
    await mock(page, world);
    const sockets = await socket(page);
    await page.goto("/");
    const dialog = page.getByRole("dialog", { name: "A spot is waiting for you" });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(dialog).toContainText("Sunday hike");
    await expect(dialog).toContainText("Held for you until 20 Dec 2099, 17:00");
    await dialog.getByRole("button", { name: "Not now" }).click();
    await expect(dialog).toBeHidden();
    // Closed for this tab: a reload does not bring it back, and the server was not told.
    await page.reload();
    await expect.poll(() => world.rsvpRequests, { timeout: 10_000 }).toBeGreaterThan(1);
    await page.waitForTimeout(300);
    await expect(dialog).toBeHidden();
    expect(
      await page.evaluate(() => sessionStorage.getItem("gatherx.offer-popup.closed")),
    ).toContain(`${OFFER_RSVP}:2`);
    // A new offer (a new version of the RSVP) arrives with a notification: the pop-up opens.
    await expect.poll(() => sockets.length, { timeout: 10_000 }).toBeGreaterThan(0);
    world.rsvps = [offeredRsvp(4)];
    const row = item("rsvp_offer", "hike", { offer: { ...OPEN_OFFER, version: 4 } });
    world.items.unshift(row);
    created(sockets.at(-1), row);
    await expect(dialog).toBeVisible();
  });

  test("accepts from the pop-up through the accept endpoint", async ({ page }) => {
    const world = newWorld({ rsvps: [offeredRsvp()] });
    await mock(page, world);
    await page.goto("/");
    const dialog = page.getByRole("dialog", { name: "A spot is waiting for you" });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await dialog.getByRole("button", { name: "Accept" }).click();
    await expect
      .poll(() => world.accepts)
      .toEqual([{ path: `/api/v1/rsvps/${OFFER_RSVP}/accept`, version: 2 }]);
    await expect(page.getByText("You're in. See you there.").first()).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  for (const query of ["", "?offer=1"]) {
    test(`the current activity keeps its Accept action without an offer pop-up ${query || "(plain link)"}`, async ({
      page,
    }) => {
      const world = newWorld({ rsvps: [offeredRsvp()] });
      await mock(page, world);
      await page.route("**/api/v1/activities/Hike1abcde", (route) =>
        route.fulfill({
          json: {
            ...ACTIVITIES.hike,
            description: "",
            category_id: "badminton",
            asks_level: false,
            organiser_name: "Ada",
            status: "published",
            visibility: "public",
            starts_at: "2099-12-20T10:00:00Z",
            ends_at: "2099-12-20T12:00:00Z",
            min_players: 4,
            max_players: 8,
            level: "all_levels",
            fee_minor_units: 0,
            currency: "MYR",
            confirmed_count: 3,
            waitlist_count: 0,
            waitlist_capacity: 4,
            version: 1,
            venue: { id: AREA, name: "Hike meeting point", area_id: AREA },
            viewer: {
              role: "offered",
              actions: ["accept_offer", "leave"],
              join_blocked: null,
              rsvp: offeredRsvp(),
            },
          },
        }),
      );
      const upcoming = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === "/api/v1/users/me/rsvps" && url.searchParams.get("limit") === "100";
      });
      await page.goto("/a/Hike1abcde" + query);
      if (query) {
        await expect(
          page.getByRole("region", { name: "A spot is being held for you" }),
        ).toBeVisible();
      }
      await expect(page.getByRole("button", { name: "Accept spot" })).toBeVisible();
      await upcoming;
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
          }),
      );
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
  }

  test("the upcoming RSVPs and the count are not requested before the first screen is idle", async ({
    page,
  }) => {
    const world = newWorld({ rsvps: [offeredRsvp()] });
    await mock(page, world);
    // Hold the idle callback until the test releases it.
    await page.addInitScript(() => {
      const held: IdleRequestCallback[] = [];
      (window as unknown as { requestIdleCallback: unknown }).requestIdleCallback = (
        callback: IdleRequestCallback,
      ) => held.push(callback);
      (window as unknown as { releaseIdle: () => void }).releaseIdle = () =>
        held
          .splice(0)
          .forEach((callback) => callback({ didTimeout: false, timeRemaining: () => 50 }));
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.waitForTimeout(600);
    expect(world.rsvpRequests).toBe(0);
    expect(world.listRequests).toBe(0);
    await page.evaluate(() => (window as unknown as { releaseIdle: () => void }).releaseIdle());
    await expect.poll(() => world.rsvpRequests).toBe(1);
    await expect.poll(() => world.listRequests).toBeGreaterThan(0);
    await expect(page.getByRole("dialog", { name: "A spot is waiting for you" })).toBeVisible();
  });
});

test("keyboard: tabs with arrow keys, open a row with Enter", async ({ page }) => {
  const world = newWorld();
  await mock(page, world);
  await page.goto("/notifications");
  await page.getByRole("tab", { name: "All" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Unread" })).toBeFocused();
  await expect(page).toHaveURL(/\?tab=unread$/);
  await page.getByRole("link", { name: /Doubles night starts in about a day/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/a\/Game1abcde$/);
});

for (const [name, viewport] of [
  ["phone", { width: 390, height: 844 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`axe: list, empty list and pop-up at ${name} in ${scheme}`, async ({ page }) => {
      const world = newWorld();
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: scheme });
      await mock(page, world);
      const check = async (label: string) => {
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(results.violations, label).toEqual([]);
      };
      await page.goto("/notifications");
      await expect(page.getByText("A spot opened up for you in Sunday hike.")).toBeVisible();
      await expect(bell(page)).toContainText("2 unread", { timeout: 10_000 });
      await check("list with unread rows and offers");
      world.items = [];
      await page.reload();
      await expect(page.getByRole("heading", { name: "Nothing here yet" })).toBeVisible();
      await check("empty list");
      world.rsvps = [offeredRsvp()];
      await page.goto("/");
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(300);
      await check("offer pop-up");
    });
  }
}

/*
 * Review screenshots (SCREENSHOTS=1), phone 390 and desktop 1440 px, light and dark, in all three
 * languages: the list with unread rows, an offer row with Accept, an ended offer row, the bell's
 * count, the list after "mark all as read", the empty list and the offer pop-up. Files go to
 * frontend/web/screenshots/<short commit hash>/notifications-* (git-ignored).
 */
for (const locale of ["en", "zh-CN", "ms"] as const) {
  test.describe(`screenshots ${locale}`, () => {
    test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");
    test.use({ locale });
    const words = {
      en: { accept: "Accept", ended: "no longer open", markAll: "Mark all as read" },
      "zh-CN": { accept: "确认参加", ended: "已不再为你保留", markAll: "全部标为已读" },
      ms: {
        accept: "Terima",
        ended: "tidak lagi terbuka",
        markAll: "Tandakan semua sebagai dibaca",
      },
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
          const file = (label: string) =>
            path.join(dir, `notifications-${locale}-${name}-${scheme}-${label}.png`);
          const world = newWorld();
          await page.setViewportSize(viewport);
          await page.emulateMedia({ colorScheme: scheme });
          await mock(page, world);
          await page.goto("/notifications");
          const offerRow = page
            .getByRole("listitem")
            .filter({ has: page.getByRole("button", { name: words.accept }) });
          await expect(offerRow).toBeVisible();
          await expect(
            bell(page).or(page.getByRole("link", { name: /^通知|^Pemberitahuan/ }).first()),
          ).toBeVisible();
          await page.waitForTimeout(1_500);
          await page.screenshot({ path: file("1-list-unread") });
          await offerRow.screenshot({ path: file("2-offer-accept") });
          await page
            .getByRole("listitem")
            .filter({ hasText: words.ended })
            .screenshot({ path: file("3-offer-ended") });
          const nav = page.getByRole("navigation").filter({ visible: true }).first();
          await nav.screenshot({ path: file("4-bell") });
          await page.getByRole("button", { name: words.markAll }).click();
          await expect.poll(() => world.readAll).toBe(1);
          await page.waitForTimeout(500);
          await page.screenshot({ path: file("5-all-read") });
          world.items = [];
          await page.reload();
          await page.waitForTimeout(800);
          await page.screenshot({ path: file("6-empty") });
          world.rsvps = [offeredRsvp()];
          await page.goto("/");
          await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
          await page.waitForTimeout(500);
          await page.screenshot({ path: file("7-popup") });
        });
      }
    }
  });
}

test("Back closes the offer that opened by itself, and only then goes back", async ({ page }) => {
  const world = newWorld();
  await mock(page, world);
  const sockets = await socket(page);
  await page.goto("/notifications");
  await expect(status(page)).toHaveText("2 unread");
  await page.getByRole("link", { name: "Home" }).first().click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => sockets.length, { timeout: 10_000 }).toBeGreaterThan(0);
  world.rsvps = [offeredRsvp()];
  created(sockets.at(-1), item("rsvp_offer", "hike", { offer: OPEN_OFFER }));
  const dialog = page.getByRole("dialog", { name: "A spot is waiting for you" });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page).toHaveURL("/notifications");
  await expect(dialog).toHaveCount(0);
  expect(world.accepts).toEqual([]);
});
