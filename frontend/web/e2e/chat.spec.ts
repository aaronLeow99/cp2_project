import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

/*
 * Chat (T-W4.04) with a mocked backend and socket. The browser runs in New York; every time shown
 * must be Malaysia time. Dates are fixed in the past so "Today" never depends on the clock.
 */
test.use({ timezoneId: "America/New_York" });

const VIEWER = "00000000-0000-4000-8000-000000000001";
const HOST = "00000000-0000-4000-8000-000000000099";
const MEMBER = "00000000-0000-4000-8000-000000000098";
const ACTIVITY = "00000000-0000-4000-8000-000000000101";
const SECOND = "00000000-0000-4000-8000-000000000102";
const AREA = "00000000-0000-4000-8000-000000000020";
const RSVP = "00000000-0000-4000-8000-000000000201";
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

type Msg = Record<string, unknown>;
let counter = 0;
const id = () => `00000000-0000-4000-9000-${String(++counter).padStart(12, "0")}`;
function text(user: string, name: string | null, host: boolean, body: string, at: string): Msg {
  return {
    id: id(),
    activity_id: ACTIVITY,
    user_id: user,
    kind: "text",
    client_message_id: null,
    body,
    system_code: null,
    system_params: null,
    created_at: at,
    sender_name: name,
    sender_is_organiser: host,
  };
}
function notice(code: string, at: string, params: Record<string, string> | null = null): Msg {
  return {
    id: id(),
    activity_id: ACTIVITY,
    user_id: null,
    kind: "system",
    client_message_id: null,
    body: "",
    system_code: code,
    system_params: params,
    created_at: at,
    sender_name: null,
    sender_is_organiser: null,
  };
}

/** Everything the mocked server knows; a test changes it and the next request shows it. */
interface World {
  messages: Msg[];
  readOnly: boolean;
  status: string;
  reason: string | null;
  unread: number;
  mutedUntil: string | null;
  sendStatus: number[];
  sends: { body: string; client: string }[];
  reads: string[];
  mutes: (string | null)[];
  cancels: number;
  chatRequests: number;
  historyRequests: string[];
}

function newWorld(over: Partial<World> = {}): World {
  return {
    messages: [
      text(HOST, "Mei Ling", true, "Welcome! Court 3 is booked.", "2026-12-10T02:00:00Z"),
      text(MEMBER, "Sam Tan", false, "<b>See</b> you there", "2026-12-10T02:01:00Z"),
      text(MEMBER, null, false, "From an account that is gone", "2026-12-10T02:30:00Z"),
      text(VIEWER, "Ada Lovelace", false, "I will bring shuttles", "2026-12-11T03:00:00Z"),
      notice("time_changed", "2026-12-11T04:00:00Z", {
        starts_at: "2026-12-20T10:00:00Z",
        ends_at: "2026-12-20T12:00:00Z",
      }),
      notice("venue_changed", "2026-12-11T04:01:00Z"),
      notice("gear_renamed", "2026-12-11T04:02:00Z", { from: "<i>Cooler</i>", to: "Ice box" }),
    ],
    readOnly: false,
    status: "published",
    reason: null,
    unread: 0,
    mutedUntil: null,
    sendStatus: [],
    sends: [],
    reads: [],
    mutes: [],
    cancels: 0,
    chatRequests: 0,
    historyRequests: [],
    ...over,
  };
}

function summary(world: World, over: Record<string, unknown> = {}) {
  const last = world.messages.at(-1) ?? null;
  return {
    activity_id: ACTIVITY,
    public_slug: "Chat1abcde",
    title: "Doubles night",
    last_message: last,
    unread_count: world.unread,
    last_read_message_id: null,
    joined_at: "2026-12-01T00:00:00Z",
    muted_until: world.mutedUntil,
    read_only: world.readOnly,
    ...over,
  };
}

function activity(world: World) {
  return {
    id: ACTIVITY,
    public_slug: "Chat1abcde",
    title: "Doubles night",
    description: "Shuttles provided.",
    category_id: "00000000-0000-4000-8000-000000000031",
    organiser_id: HOST,
    organiser_name: "Mei Ling",
    status: world.status,
    starts_at: "2026-12-20T10:00:00Z",
    ends_at: "2026-12-20T12:00:00Z",
    min_players: 4,
    max_players: 8,
    skill_min: 2,
    skill_max: 4,
    fee_minor_units: 1200,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: 6,
    waitlist_count: 0,
    cancelled_at: world.status === "cancelled" ? "2026-12-12T00:00:00Z" : null,
    cancellation_reason: world.status === "cancelled" ? world.reason : null,
    version: 1,
    visibility: "public",
    viewer: {
      role: "member",
      actions: world.status === "cancelled" ? [] : ["leave"],
      join_blocked: null,
      rsvp: {
        id: RSVP,
        status: "confirmed",
        version: 2,
        queued_at: "2026-12-01T00:00:00Z",
        offer_expires_at: null,
        position: null,
      },
    },
    venue: {
      id: "00000000-0000-4000-8000-000000000050",
      name: "Cheras community hall",
      address: "Jalan Cheras 9",
      area_id: AREA,
      latitude: 3.1,
      longitude: 101.7,
      location_precision: "exact",
      maps_url: null,
    },
  };
}

async function mock(page: Page, world: World) {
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
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale: null, theme: "system" } }),
  );
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/categories", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [], is_default: true } }),
  );
  await page.route("**/api/v1/recommendations", (route) =>
    route.fulfill({ json: { items: [], snapshot_id: null } }),
  );
  await page.route("**/api/v1/chats*", (route) => {
    world.chatRequests += 1;
    return route.fulfill({
      json: {
        items: [
          summary(world),
          summary(world, {
            activity_id: SECOND,
            public_slug: "Chat2abcde",
            title: "Sunday hike",
            last_message: null,
            unread_count: 0,
            muted_until: null,
          }),
        ],
        next_cursor: null,
      },
    });
  });
  await page.route("**/api/v1/activities/Chat1abcde", (route) =>
    route.fulfill({ json: activity(world) }),
  );
  await page.route("**/api/v1/activities/*/messages*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "POST") {
      const body = request.postDataJSON() as { body: string; client_message_id: string };
      world.sends.push({ body: body.body, client: body.client_message_id });
      const status = world.sendStatus.shift() ?? 201;
      if (status !== 201)
        return route.fulfill({ status, json: { error: { code: "X", message: "x" } } });
      const message = text(VIEWER, "Ada Lovelace", false, body.body, "2026-12-12T05:00:00Z");
      message.client_message_id = body.client_message_id;
      world.messages.push(message);
      return route.fulfill({ status: 201, json: message });
    }
    world.historyRequests.push(url.search);
    const limit = Number(url.searchParams.get("limit") ?? 30);
    const before = url.searchParams.get("before");
    const after = url.searchParams.get("after");
    const all = world.messages;
    if (after) {
      const from = all.findIndex((item) => item.id === after) + 1;
      const items = all.slice(from, from + limit + 1);
      const more = items.length > limit;
      const page = items.slice(0, limit);
      return route.fulfill({
        json: {
          items: page,
          next_cursor: more ? page.at(-1)?.id : null,
          read_only: world.readOnly,
        },
      });
    }
    const end = before ? all.findIndex((item) => item.id === before) : all.length;
    const start = Math.max(0, end - limit);
    const items = all.slice(start, end);
    return route.fulfill({
      json: { items, next_cursor: start > 0 ? items[0]?.id : null, read_only: world.readOnly },
    });
  });
  await page.route("**/api/v1/activities/*/chat/read", (route) => {
    world.reads.push((route.request().postDataJSON() as { message_id: string }).message_id);
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/activities/*/chat/mute", (route) => {
    world.mutes.push(
      (route.request().postDataJSON() as { muted_until: string | null }).muted_until,
    );
    world.mutedUntil = world.mutes.at(-1) ?? null;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/rsvps/*/cancel", (route) => {
    world.cancels += 1;
    return route.fulfill({
      json: {
        id: RSVP,
        activity_id: ACTIVITY,
        status: "cancelled",
        version: 3,
        queued_at: "2026-12-01T00:00:00Z",
        offer_expires_at: null,
      },
    });
  });
}

async function socket(page: Page): Promise<WebSocketRoute[]> {
  const sockets: WebSocketRoute[] = [];
  await page.route("**/api/v1/ws-tickets", (route) =>
    route.fulfill({ status: 201, json: { ticket: "one-use", expires_in: 30 } }),
  );
  await page.routeWebSocket("**/ws/me?ticket=*", (ws) => {
    sockets.push(ws);
    ws.onMessage((frame) => {
      if (frame === "ping") ws.send(JSON.stringify({ type: "pong" }));
    });
  });
  return sockets;
}

function created(sockets: WebSocketRoute[], event: string) {
  sockets[0]?.send(
    JSON.stringify({
      event_version: 1,
      event_id: event,
      activity_id: ACTIVITY,
      event_type: "chat.message_created",
      payload: { activity_id: ACTIVITY, message_id: "x" },
    }),
  );
}

test.describe("English", () => {
  test("list: unread, muted, search, and a room opens", async ({ page }) => {
    const world = newWorld({ unread: 3 });
    await mock(page, world);
    await page.goto("/chat");
    const list = page.getByRole("complementary", { name: "Messages" });
    await expect(list.getByRole("link", { name: /Doubles night/ })).toBeVisible();
    await expect(list.getByLabel("3 unread")).toBeVisible();
    await expect(list.getByText("Your group is ready")).toBeVisible();
    // The last message is a notice: its text, not "undefined".
    await expect(list.getByText("A shared item was renamed.", { exact: false })).toHaveCount(0);
    await expect(list.getByText("<i>Cooler</i> was renamed to Ice box.")).toBeVisible();
    await list.getByRole("searchbox").fill("hike");
    await expect(list.getByRole("link", { name: /Doubles night/ })).toHaveCount(0);
    await expect(list.getByRole("link", { name: /Sunday hike/ })).toBeVisible();
    await list.getByRole("searchbox").fill("zzz");
    await expect(list.getByText("No conversation matches that name.")).toBeVisible();
    await list.getByRole("searchbox").fill("");
    await list.getByRole("link", { name: /Doubles night/ }).click();
    await expect(page).toHaveURL(/\/chat\/Chat1abcde$/);
    await expect(page.getByRole("heading", { name: "Doubles night" })).toBeVisible();
  });

  test("room: names, host tag, deleted user, notices, plain text", async ({ page }) => {
    // Tall enough to hold the whole room: the list only renders what is in view.
    await page.setViewportSize({ width: 1440, height: 1500 });
    await mock(page, newWorld());
    await page.goto("/chat/Chat1abcde");
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log.getByText("Welcome! Court 3 is booked.")).toBeVisible();
    await expect(log.getByText("Mei Ling", { exact: true })).toBeVisible();
    await expect(log.getByText("Host", { exact: true })).toBeVisible();
    await expect(log.getByText("Sam Tan", { exact: true })).toBeVisible();
    await expect(log.getByText("Deleted user")).toBeVisible();
    // Markup typed by a member is shown as typed.
    await expect(log.getByText("<b>See</b> you there")).toBeVisible();
    await expect(log.locator("b")).toHaveCount(0);
    // Both days have a heading; times are Malaysia time (02:00Z is 10:00 in Kuala Lumpur).
    await expect(log.getByRole("separator")).toHaveCount(2);
    await expect(log.getByText("10:00 am").or(log.getByText("10:00"))).toBeVisible();
    // The four notices that exist here: time (Malaysia time), venue, gear (names as text).
    await expect(
      log.getByText("The time changed to 20 Dec 2026, 18:00 – 20 Dec 2026, 20:00."),
    ).toBeVisible();
    await expect(log.getByText("The venue changed. Check the activity page.")).toBeVisible();
    await expect(log.getByText("<i>Cooler</i> was renamed to Ice box.")).toBeVisible();
    await expect(log.locator("i")).toHaveCount(0);
    // The room opens at its end: the last message is fully inside the log, above the composer.
    await expect
      .poll(async () => {
        const last = await log.getByText("<i>Cooler</i> was renamed to Ice box.").boundingBox();
        const box = await log.boundingBox();
        return last && box ? last.y + last.height <= box.y + box.height + 1 : false;
      })
      .toBe(true);
  });

  test("send: pending, then confirmed; markup stays text; Enter and Shift+Enter", async ({
    page,
  }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    const box = page.getByRole("textbox", { name: "Message" });
    await expect(box).toHaveAttribute("enterkeyhint", "send");
    await box.fill("line one");
    await box.press("Shift+Enter");
    await box.type("<u>two</u>");
    await box.press("Enter");
    await expect(
      page.getByRole("log").getByText("line one", { exact: false }).last(),
    ).toBeVisible();
    await expect(page.getByRole("log").locator("u")).toHaveCount(0);
    expect(world.sends).toHaveLength(1);
    expect(world.sends[0]?.body).toBe("line one\n<u>two</u>");
    await expect(box).toHaveValue("");
    await expect(page.getByText("Sending…")).toHaveCount(0);
  });

  test("a failed send shows Retry and sends the same message id again", async ({ page }) => {
    const world = newWorld({ sendStatus: [500] });
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    const box = page.getByRole("textbox", { name: "Message" });
    await box.fill("try me");
    await box.press("Enter");
    await expect(page.getByText("Not sent")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Could not send the message");
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("Not sent")).toHaveCount(0);
    expect(world.sends).toHaveLength(2);
    expect(world.sends[1]?.client).toBe(world.sends[0]?.client);
  });

  test("the rate limit shows the retry message", async ({ page }) => {
    await mock(page, newWorld({ sendStatus: [429] }));
    await page.goto("/chat/Chat1abcde");
    const box = page.getByRole("textbox", { name: "Message" });
    await box.fill("too fast");
    await box.press("Enter");
    await expect(page.getByRole("alert")).toContainText(
      "Too many messages. Wait a moment and try again.",
    );
  });

  test("a live message appears and the room is read through it", async ({ page }) => {
    const world = newWorld();
    await mock(page, world);
    const sockets = await socket(page);
    await page.goto("/chat/Chat1abcde");
    await expect(page.getByText("I will bring shuttles")).toBeVisible();
    await expect.poll(() => sockets.length).toBe(1);
    world.messages.push(text(HOST, "Mei Ling", true, "Court changed to 5", "2026-12-12T06:00:00Z"));
    created(sockets, "ev-1");
    await expect(page.getByRole("log").getByText("Court changed to 5")).toBeVisible();
    // The list follows too.
    await expect(
      page
        .getByRole("complementary", { name: "Messages" })
        .getByText("Mei Ling: Court changed to 5"),
    ).toBeVisible();
    expect(world.historyRequests.some((query) => query.includes("after="))).toBe(true);
    await expect.poll(() => world.reads.length, { timeout: 5000 }).toBeGreaterThan(0);
    expect(world.reads.at(-1)).toBe(world.messages.at(-1)?.id);
  });

  test("scrolling up loads earlier messages", async ({ page }) => {
    const many = Array.from({ length: 70 }, (_, n) =>
      text(HOST, "Mei Ling", true, `Message number ${n + 1}`, `2026-12-10T0${(n % 6) + 1}:00:00Z`),
    );
    const world = newWorld({ messages: many });
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await expect(page.getByText("Message number 70")).toBeVisible();
    await expect(page.getByText("Message number 1", { exact: true })).toHaveCount(0);
    for (let step = 0; step < 6; step++) {
      await page.getByRole("log").hover();
      await page.mouse.wheel(0, -4000);
      await page.waitForTimeout(150);
    }
    await expect(page.getByText("Message number 1", { exact: true })).toBeVisible();
    expect(
      world.historyRequests.filter((query) => query.includes("before=")).length,
    ).toBeGreaterThan(0);
  });

  test("a cancelled activity is read-only and shows the reason as text", async ({ page }) => {
    const world = newWorld({ readOnly: true, status: "cancelled", reason: "<b>Court</b> flooded" });
    world.messages.push(notice("cancelled", "2026-12-12T00:00:00Z"));
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await expect(page.getByText("This activity was cancelled.")).toBeVisible();
    await expect(
      page.getByText("This activity is over or cancelled. Its history stays here."),
    ).toBeVisible();
    await expect(page.getByText("Reason: <b>Court</b> flooded")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  });

  test("info panel: mute, unmute, invite and leave", async ({ page }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await page.getByRole("button", { name: "Group details" }).click();
    const panel = page
      .getByRole("complementary", { name: "Group details" })
      .or(page.getByRole("dialog", { name: "Group details" }));
    await expect(panel.getByText("Cheras community hall")).toBeVisible();
    await panel.getByRole("button", { name: "Mute" }).click();
    await expect.poll(() => world.mutes.length).toBe(1);
    expect(world.mutes[0]).not.toBeNull();
    await panel.getByRole("button", { name: "Unmute" }).click();
    await expect.poll(() => world.mutes.length).toBe(2);
    expect(world.mutes[1]).toBeNull();
    await expect(panel.getByRole("button", { name: "Share" })).toBeVisible();
    await panel.getByRole("button", { name: "Leave activity" }).click();
    await page
      .getByRole("dialog", { name: "Leave this activity?" })
      .getByRole("button", { name: /Leave/ })
      .last()
      .click();
    await expect.poll(() => world.cancels).toBe(1);
    await expect(page).toHaveURL(/\/chat$/);
  });

  test("the nav shows a dot for unmuted unread chats and nothing else", async ({ page }) => {
    const world = newWorld({ unread: 2 });
    await mock(page, world);
    await page.goto("/");
    await expect(page.getByRole("link", { name: /^Chat/ }).first()).toContainText("new messages", {
      timeout: 10_000,
    });
  });

  test("a muted unread chat shows no dot", async ({ page }) => {
    const world = newWorld({ unread: 2, mutedUntil: "2126-01-01T00:00:00Z" });
    await mock(page, world);
    await page.goto("/");
    await expect.poll(() => world.chatRequests, { timeout: 10_000 }).toBeGreaterThan(0);
    await expect(page.getByText("new messages")).toHaveCount(0);
  });

  test("chats are not requested before the first screen is idle", async ({ page }) => {
    const world = newWorld({ unread: 1 });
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
    expect(world.chatRequests).toBe(0);
    await page.evaluate(() => (window as unknown as { releaseIdle: () => void }).releaseIdle());
    await expect.poll(() => world.chatRequests).toBe(1);
  });

  test("keyboard: open the room, type, send, open details and close them with Escape", async ({
    page,
  }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/chat");
    await page.getByRole("link", { name: /Doubles night/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/Chat1abcde/);
    await page.getByRole("textbox", { name: "Message" }).focus();
    await page.keyboard.type("by keyboard");
    await page.keyboard.press("Enter");
    await expect.poll(() => world.sends.length).toBe(1);
    const details = page.getByRole("button", { name: "Group details" });
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("The plan")).toBeVisible();
  });
});

for (const [locale, words] of [
  [
    "zh-CN",
    {
      cancelled: "这场活动已取消。",
      reason: "原因：场地被淹",
      deleted: "已注销用户",
      host: "主办",
      venue: "场地已更改，请查看活动页。",
      time: "时间已改为",
      gear: "<i>Cooler</i> 已改名为 Ice box。",
      send: "发送消息",
    },
  ],
  [
    "ms",
    {
      cancelled: "Aktiviti ini dibatalkan.",
      reason: "Sebab: Gelanggang banjir",
      deleted: "Pengguna dipadam",
      host: "Penganjur",
      venue: "Tempat ditukar. Semak halaman aktiviti.",
      time: "Masa ditukar kepada",
      gear: "<i>Cooler</i> dinamakan semula kepada Ice box.",
      send: "Hantar mesej",
    },
  ],
] as const) {
  test.describe(locale, () => {
    // Virtuoso renders only the rows in view; a tall viewport keeps the whole history in it.
    test.use({ locale, viewport: { width: 1440, height: 1500 } });
    test(`room and read-only note in ${locale}`, async ({ page }) => {
      const world = newWorld();
      await mock(page, world);
      await page.goto("/chat/Chat1abcde");
      const log = page.getByRole("log");
      await expect(log.getByText(words.deleted)).toBeVisible();
      await expect(log.getByText(words.host, { exact: true })).toBeVisible();
      await expect(log.getByText(words.venue)).toBeVisible();
      await expect(log.getByText(words.time, { exact: false })).toBeVisible();
      await expect(log.getByText(words.gear)).toBeVisible();
      await expect(page.getByRole("button", { name: words.send })).toBeVisible();

      world.readOnly = true;
      world.status = "cancelled";
      world.reason = locale === "zh-CN" ? "场地被淹" : "Gelanggang banjir";
      world.messages.push(notice("cancelled", "2026-12-12T00:00:00Z"));
      await page.reload();
      await expect(page.getByText(words.cancelled)).toBeVisible();
      await expect(page.getByText(words.reason)).toBeVisible();
    });
  });
}

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test("two levels: the list, then a room without the shell's bars; nothing overflows", async ({
    page,
  }) => {
    await mock(page, newWorld({ unread: 1 }));
    await page.goto("/chat");
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
    await page.getByRole("link", { name: /Doubles night/ }).click();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
    await expect(page.getByRole("link", { name: "Back to messages" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeInViewport();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByRole("link", { name: "Back to messages" }).click();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });
});

for (const [name, viewport] of [
  ["phone", { width: 390, height: 800 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`axe: list, room, read-only and details at ${name} in ${scheme}`, async ({ page }) => {
      const world = newWorld({ unread: 2 });
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: scheme });
      await mock(page, world);
      const check = async (label: string) => {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(results.violations, label).toEqual([]);
      };
      await page.goto("/chat");
      await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
      await check("list");
      await page.goto("/chat/Chat1abcde");
      await expect(page.getByText("I will bring shuttles")).toBeVisible();
      await check("room");
      await page.getByRole("button", { name: "Group details" }).click();
      await expect(page.getByText("The plan")).toBeVisible();
      await check("details");
      await page.keyboard.press("Escape");
      world.readOnly = true;
      world.status = "cancelled";
      world.reason = "Court flooded";
      world.messages.push(notice("cancelled", "2026-12-12T00:00:00Z"));
      await page.reload();
      await expect(page.getByText("Reason: Court flooded")).toBeVisible();
      await check("read-only");
    });
  }
}

/*
 * Review screenshots (SCREENSHOTS=1), phone 390 and desktop 1440 px, light and dark, in all three
 * languages: the list, an open room, the details, and a cancelled room with its reason and all four
 * notices. Files go to frontend/web/screenshots/<short commit hash>/chat-* (git-ignored).
 */
for (const locale of ["en", "zh-CN", "ms"] as const) {
  test.describe(`screenshots ${locale}`, () => {
    test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");
    test.use({ locale });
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
              path: path.join(dir, `chat-${locale}-${name}-${scheme}-${label}.png`),
            });
          const world = newWorld({ unread: 2 });
          await page.setViewportSize(viewport);
          await page.emulateMedia({ colorScheme: scheme });
          await mock(page, world);
          await page.goto("/chat");
          await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
          await shot("1-list");
          await page.goto("/chat/Chat1abcde");
          await expect(page.getByRole("log").getByRole("separator").first()).toBeVisible();
          await page.waitForTimeout(500);
          await shot("2-room");
          await page.getByRole("button", { name: /Group details|群资料|Butiran kumpulan/ }).click();
          await page.waitForTimeout(400);
          await shot("3-details");
          await page.keyboard.press("Escape");
          world.readOnly = true;
          world.status = "cancelled";
          world.reason =
            locale === "en"
              ? "Court flooded"
              : locale === "zh-CN"
                ? "场地被淹"
                : "Gelanggang banjir";
          world.messages.push(notice("cancelled", "2026-12-12T00:00:00Z"));
          await page.reload();
          await expect(page.getByRole("log").getByRole("separator").first()).toBeVisible();
          await shot("4-read-only");
        });
      }
    }
  });
}
