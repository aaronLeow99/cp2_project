import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { expectBackCloses, expectQuestion, gotoFromOutside } from "./back";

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
/** Plain messages from another member, an hour apart, to make the room scroll. */
function longer(count: number): Msg[] {
  return Array.from({ length: count }, (_, index) =>
    text(
      MEMBER,
      "Sam Tan",
      false,
      `Message ${index + 1}`,
      new Date(Date.UTC(2026, 11, 1, index)).toISOString(),
    ),
  );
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

const OPTIONS = [
  { id: "00000000-0000-4000-a000-000000000001", label: "Nasi lemak" },
  { id: "00000000-0000-4000-a000-000000000002", label: "Roti canai" },
  { id: "00000000-0000-4000-a000-000000000003", label: "Teh tarik" },
] as const;

/** A poll by the host; `counts` follow OPTIONS, `mine` is the index the viewer voted for. */
function poll(
  over: {
    question?: string;
    counts?: number[];
    mine?: number | null;
    closesAt?: string | null;
    closed?: boolean;
    revision?: number;
    at?: string;
  } = {},
): Msg {
  const counts = over.counts ?? [2, 1, 0];
  return {
    id: id(),
    activity_id: ACTIVITY,
    user_id: HOST,
    kind: "poll",
    client_message_id: null,
    body: over.question ?? "Where do we eat after the game?",
    system_code: null,
    system_params: null,
    created_at: over.at ?? "2026-12-11T05:00:00Z",
    sender_name: "Mei Ling",
    sender_is_organiser: true,
    poll: {
      options: OPTIONS.map((option, index) => ({ ...option, votes: counts[index] ?? 0 })),
      voters: counts.reduce((total, count) => total + count, 0),
      closes_at: over.closesAt ?? null,
      closed: over.closed ?? false,
      my_option_id: over.mine == null ? null : OPTIONS[over.mine]?.id,
      revision: over.revision ?? 1,
    },
  };
}

/** The colours an element is painted with, its translucent layers flattened, as contrast ratios. */
async function painted(element: Locator) {
  return element.evaluate((node) => {
    const parse = (colour: string) => {
      const [r = 0, g = 0, b = 0, a = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number);
      return { rgb: [r, g, b], a };
    };
    const layers: ReturnType<typeof parse>[] = [];
    for (let at: Element | null = node; at; at = at.parentElement)
      layers.unshift(parse(getComputedStyle(at).backgroundColor));
    const flat = (stack: typeof layers) =>
      stack.reduce(
        (under, { rgb, a }) => under.map((channel, i) => rgb[i] * a + channel * (1 - a)),
        [255, 255, 255],
      );
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((channel) => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: number[], b: number[]) => {
      const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (high + 0.05) / (low + 0.05);
    };
    const style = getComputedStyle(node);
    const fill = flat(layers);
    const behind = flat(layers.slice(0, -1));
    return {
      text: contrast(parse(style.color).rgb, fill),
      fill: contrast(fill, behind),
      border:
        style.borderTopWidth === "0px" ? 1 : contrast(parse(style.borderTopColor).rgb, behind),
    };
  });
}

/** Everything the mocked server knows; a test changes it and the next request shows it. */
interface World {
  messages: Msg[];
  readOnly: boolean;
  status: string;
  reason: string | null;
  /** The host deleted their account; the API then sends the name in English (ADR 0028). */
  hostDeleted: boolean;
  unread: number;
  mutedUntil: string | null;
  sendStatus: number[];
  /** While set, the server holds each send until this settles; the test settles it. */
  sendHold: Promise<void> | null;
  /** One hold per send, in order, before `sendHold`: answers the sends one at a time. */
  sendHolds: Promise<void>[];
  /** How long the server takes to answer a history request, in milliseconds. */
  historyDelayMs: number;
  sends: { body: string; client: string }[];
  reads: string[];
  mutes: (string | null)[];
  cancels: number;
  chatRequests: number;
  historyRequests: string[];
  /** Poll requests the server saw, and the next refusals to give (status and error code). */
  pollCreates: Record<string, unknown>[];
  votes: { method: string; option?: string }[];
  pollRefusals: { status: number; code: string }[];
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
    hostDeleted: false,
    unread: 0,
    mutedUntil: null,
    sendStatus: [],
    sendHold: null,
    sendHolds: [],
    historyDelayMs: 0,
    sends: [],
    reads: [],
    mutes: [],
    cancels: 0,
    chatRequests: 0,
    historyRequests: [],
    pollCreates: [],
    votes: [],
    pollRefusals: [],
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
    asks_level: false,
    organiser_id: HOST,
    organiser_name: world.hostDeleted ? "Deleted user" : "Mei Ling",
    organiser_deleted: world.hostDeleted,
    status: world.status,
    starts_at: "2026-12-20T10:00:00Z",
    ends_at: "2026-12-20T12:00:00Z",
    min_players: 4,
    max_players: 8,
    level: "all_levels",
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

/** The server decides `closed` by its clock: a poll past its deadline reads as closed. */
function settle(world: World) {
  for (const message of world.messages) {
    const open = message.poll as { closes_at: string | null; closed: boolean } | undefined;
    if (open?.closes_at && Date.now() >= Date.parse(open.closes_at)) open.closed = true;
  }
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
  await page.route("**/api/v1/recommendations?*", (route) =>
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
  await page.route("**/api/v1/activities/*/polls", (route) => {
    const body = route.request().postDataJSON() as {
      client_message_id: string;
      question: string;
      options: string[];
      closes_at: string | null;
    };
    world.pollCreates.push(body);
    const refusal = world.pollRefusals.shift();
    if (refusal)
      return route.fulfill({
        status: refusal.status,
        json: { error: { code: refusal.code, message: "x" } },
      });
    const message = poll({ question: body.question, counts: [], closesAt: body.closes_at });
    message.user_id = VIEWER;
    message.sender_name = "Ada Lovelace";
    message.sender_is_organiser = false;
    message.client_message_id = body.client_message_id;
    message.created_at = "2026-12-12T05:00:00Z";
    (message.poll as { options: unknown }).options = body.options.map((label, index) => ({
      id: `00000000-0000-4000-b000-00000000000${index}`,
      label,
      votes: 0,
    }));
    world.messages.push(message);
    return route.fulfill({ status: 201, json: message });
  });
  await page.route("**/api/v1/activities/*/polls/*/vote", (route) => {
    const request = route.request();
    const messageId = request.url().split("/polls/")[1]?.split("/")[0];
    const message = world.messages.find((item) => item.id === messageId);
    const state = message?.poll as
      | {
          options: { id: string; votes: number }[];
          voters: number;
          my_option_id: string | null;
          closed: boolean;
          revision: number;
        }
      | undefined;
    const option = request.method() === "PUT" ? request.postDataJSON().option_id : undefined;
    world.votes.push({ method: request.method(), option });
    settle(world);
    const refusal =
      world.pollRefusals.shift() ?? (state?.closed ? { status: 409, code: "POLL_CLOSED" } : null);
    if (refusal || !state)
      return route.fulfill({
        status: refusal?.status ?? 404,
        json: { error: { code: refusal?.code ?? "NOT_FOUND", message: "x" } },
      });
    const mineBefore = state.options.find((item) => item.id === state.my_option_id);
    if (mineBefore) mineBefore.votes -= 1;
    const chosen = state.options.find((item) => item.id === option);
    if (chosen) chosen.votes += 1;
    state.my_option_id = chosen?.id ?? null;
    state.voters = state.options.reduce((total, item) => total + item.votes, 0);
    state.revision += 1;
    return route.fulfill({ json: state });
  });
  await page.route("**/api/v1/activities/*/messages*", async (route) => {
    settle(world);
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "POST") {
      const body = request.postDataJSON() as { body: string; client_message_id: string };
      world.sends.push({ body: body.body, client: body.client_message_id });
      const status = world.sendStatus.shift() ?? 201;
      const hold = world.sendHolds.shift() ?? world.sendHold;
      if (hold) await hold;
      if (status !== 201)
        return route.fulfill({ status, json: { error: { code: "X", message: "x" } } });
      const message = text(VIEWER, "Ada Lovelace", false, body.body, "2026-12-12T05:00:00Z");
      message.client_message_id = body.client_message_id;
      world.messages.push(message);
      return route.fulfill({ status: 201, json: message });
    }
    world.historyRequests.push(url.search);
    if (world.historyDelayMs) await new Promise((done) => setTimeout(done, world.historyDelayMs));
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

  test(
    "send: pending, then confirmed; markup stays text; Enter and Shift+Enter",
    { tag: "@pr-smoke" },
    async ({ page }) => {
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
    },
  );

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

  test("a send right after opening, before the list settles, shows Not sent in view", async ({
    page,
  }) => {
    // Short rows first and tall ones last: the list's first guess at the row heights is far off,
    // so a scroll made before it has measured them stops short of the end.
    const tall = longer(6).map((message, index) => ({
      ...message,
      body: Array.from({ length: 12 }, (_, line) => `Tall ${index + 1}, line ${line + 1}`).join(
        "\n",
      ),
    }));
    const world = newWorld({ sendStatus: [500], messages: [...longer(30), ...tall] });
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    const box = page.getByRole("textbox", { name: "Message" });
    await box.fill("try me");
    // Send the moment the list appears, before it has measured its rows and settled at the end.
    await page.locator("[data-virtuoso-scroller]").waitFor({ state: "attached" });
    await box.press("Enter");
    await expect(page.getByText("Not sent", { exact: true })).toBeInViewport();
    await expect(page.getByRole("button", { name: "Retry" })).toBeInViewport();
    await expect(page.getByRole("button", { name: /not sent/ })).toHaveCount(0);
  });

  test("a send that fails after scrolling up keeps the place and offers a jump", async ({
    page,
  }) => {
    let answer: () => void = () => undefined;
    const world = newWorld({
      sendStatus: [500, 500],
      sendHold: new Promise<void>((done) => {
        answer = done;
      }),
      messages: longer(60),
    });
    await mock(page, world);
    // Review screenshots: NOT_SENT_SCREENSHOTS names a folder, NOT_SENT_WIDTH the page width.
    const shots = process.env.NOT_SENT_SCREENSHOTS;
    const width = Number(process.env.NOT_SENT_WIDTH) || 0;
    if (width) await page.setViewportSize({ width, height: 900 });
    await page.goto("/chat/Chat1abcde");
    const log = page.getByRole("log");
    await expect(log.getByText("Message 60", { exact: true })).toBeVisible();
    const box = page.getByRole("textbox", { name: "Message" });
    for (const body of ["first try", "second try"]) {
      await box.fill(body);
      await box.press("Enter");
    }
    await expect(page.getByText("Sending…")).toHaveCount(2);
    // The viewer scrolls up to older messages before the server answers.
    const scroller = page.locator("[data-virtuoso-scroller]");
    const top = () => scroller.evaluate((element) => Math.round(element.scrollTop));
    const fromBottom = () =>
      scroller.evaluate((element) =>
        Math.round(element.scrollHeight - element.scrollTop - element.clientHeight),
      );
    const scrollUp = async () => {
      await log.hover();
      for (let step = 0; step < 40 && (await fromBottom()) < 1000; step += 1) {
        await page.mouse.wheel(0, -400);
        await page.waitForTimeout(50);
      }
      await expect.poll(fromBottom).toBeGreaterThan(1000);
      // Wheel scrolling animates: wait until the list has stopped.
      await expect
        .poll(async () => {
          const before = await top();
          await page.waitForTimeout(150);
          return (await top()) === before;
        })
        .toBe(true);
    };
    await scrollUp();
    // Only now does the server answer: both sends fail while the viewer reads older messages.
    answer();
    const jump = page.getByRole("button", { name: "2 messages not sent" });
    await expect(jump).toBeVisible();
    const place = await top();
    await page.waitForTimeout(300);
    expect(Math.abs((await top()) - place)).toBeLessThan(2);
    for (const line of await page.getByText("Not sent", { exact: true }).all())
      await expect(line).not.toBeInViewport();
    if (shots)
      await page.screenshot({
        path: `${shots}/${width || "default"}-chat-not-sent.png`,
        animations: "disabled",
      });

    // Keyboard: the button takes the viewer to the message and onto its Retry.
    await jump.focus();
    await page.keyboard.press("Enter");
    const retry = page.getByRole("button", { name: "Retry" }).first();
    await expect(retry).toBeFocused();
    await expect(page.getByText("Not sent", { exact: true }).first()).toBeInViewport();
    await expect(jump).toHaveCount(0);
    world.sendHold = null;
    await page.keyboard.press("Enter");
    await expect(page.getByText("Not sent", { exact: true })).toHaveCount(1);

    // Scrolled up again with one still unsent: the count follows, and a retry that works clears it.
    await scrollUp();
    const one = page.getByRole("button", { name: "1 message not sent" });
    await expect(one).toBeVisible();
    await one.click();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("Not sent", { exact: true })).toHaveCount(0);
    await scrollUp();
    await expect(page.getByRole("button", { name: /not sent/ })).toHaveCount(0);
    expect(world.sends).toHaveLength(4);
  });

  test("one send works and one fails while scrolled up: the place stays, the jump says 1", async ({
    page,
  }) => {
    const answers: (() => void)[] = [];
    const world = newWorld({
      sendStatus: [201, 500],
      sendHolds: [0, 1].map(() => new Promise<void>((done) => answers.push(done))),
      messages: longer(60),
    });
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    const log = page.getByRole("log");
    await expect(log.getByText("Message 60", { exact: true })).toBeVisible();
    const box = page.getByRole("textbox", { name: "Message" });
    for (const body of ["first try", "second try"]) {
      await box.fill(body);
      await box.press("Enter");
    }
    await expect(page.getByText("Sending…")).toHaveCount(2);
    const scroller = page.locator("[data-virtuoso-scroller]");
    const top = () => scroller.evaluate((element) => Math.round(element.scrollTop));
    const fromBottom = () =>
      scroller.evaluate((element) =>
        Math.round(element.scrollHeight - element.scrollTop - element.clientHeight),
      );
    await log.hover();
    for (let step = 0; step < 40 && (await fromBottom()) < 1000; step += 1) {
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(50);
    }
    await expect.poll(fromBottom).toBeGreaterThan(1000);
    await expect
      .poll(async () => {
        const before = await top();
        await page.waitForTimeout(150);
        return (await top()) === before;
      })
      .toBe(true);
    const place = await top();

    // The first send works: the viewer is not pulled down.
    answers[0]?.();
    await expect.poll(() => world.messages.length).toBe(61);
    await page.waitForTimeout(400);
    expect(Math.abs((await top()) - place)).toBeLessThan(2);
    // The second fails: still not pulled down, and the jump counts the one left.
    answers[1]?.();
    await expect(page.getByRole("button", { name: "1 message not sent" })).toBeVisible();
    await page.waitForTimeout(400);
    expect(Math.abs((await top()) - place)).toBeLessThan(2);
    for (const line of await page.getByText("Not sent", { exact: true }).all())
      await expect(line).not.toBeInViewport();
    expect(world.sends).toHaveLength(2);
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
    const timeline = page.getByRole("log");
    await expect(timeline.getByText("Message number 70", { exact: true })).toBeVisible();
    await expect(timeline.getByText("Message number 1", { exact: true })).toHaveCount(0);
    for (let step = 0; step < 6; step++) {
      await timeline.hover();
      await page.mouse.wheel(0, -4000);
      await page.waitForTimeout(150);
    }
    await expect(timeline.getByText("Message number 1", { exact: true })).toBeVisible();
    expect(
      world.historyRequests.filter((query) => query.includes("before=")).length,
    ).toBeGreaterThan(0);
  });

  test("a cancelled activity is read-only and shows the reason as text", async ({ page }) => {
    const world = newWorld({ readOnly: true, status: "cancelled", reason: "<b>Court</b> flooded" });
    world.messages.push(notice("cancelled", "2026-12-12T00:00:00Z"));
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    // The list beside the room previews the same notice, so look in the room.
    await expect(page.getByRole("log").getByText("This activity was cancelled.")).toBeVisible();
    await expect(
      page.getByText("This activity is over or cancelled. Its history stays here."),
    ).toBeVisible();
    await expect(page.getByText("Reason: <b>Court</b> flooded")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  });

  test("info panel: mute, unmute, copy link and leave", async ({ page }) => {
    const world = newWorld();
    // Before the activity: a past one has no link to share.
    await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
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
    await expect(panel.getByRole("button", { name: "Copy link" })).toBeVisible();
    await shots(page, "details");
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

function pollUpdated(
  sockets: WebSocketRoute[],
  event: string,
  message: Msg,
  revision: number,
  counts: number[],
) {
  sockets[0]?.send(
    JSON.stringify({
      event_version: 1,
      event_id: event,
      activity_id: ACTIVITY,
      event_type: "chat.poll_updated",
      payload: {
        activity_id: ACTIVITY,
        message_id: message.id,
        revision,
        voters: counts.reduce((total, count) => total + count, 0),
        options: OPTIONS.map((option, index) => ({ id: option.id, votes: counts[index] ?? 0 })),
      },
    }),
  );
}

test.describe("polls", () => {
  // Virtuoso renders only the rows in view; a tall viewport keeps the whole history in it.
  test.use({ viewport: { width: 1440, height: 1500 } });

  test("starts a poll from the message box: presets, validation, and the card appears", async ({
    page,
  }) => {
    const world = newWorld();
    await mock(page, world);
    // The activity starts on 20 Dec 2026: two days ahead, so all four presets are offered.
    await page.clock.setFixedTime(new Date("2026-12-18T10:00:00Z"));
    await page.goto("/chat/Chat1abcde");
    await page.getByRole("button", { name: "Start a poll" }).click();
    const dialog = page.getByRole("dialog", { name: "Start a poll" });
    await expect(dialog.getByRole("radio")).toHaveCount(4);
    await expect(dialog.getByRole("radio", { name: "No deadline" })).toBeChecked();
    await dialog.getByRole("button", { name: "Start poll" }).click();
    await expect(dialog.getByText("Fill in this field.")).toBeVisible();
    await expect(dialog.getByText("Give 2 to 6 different options.")).toBeVisible();
    await dialog.getByRole("textbox", { name: "Question" }).fill("<b>Where</b> to eat?");
    await dialog.getByRole("textbox", { name: "Option 1" }).fill("Nasi lemak");
    await dialog.getByRole("textbox", { name: "Option 2" }).fill("<i>Roti</i>");
    await dialog.getByRole("radio", { name: "In 1 hour" }).check();
    await dialog.getByRole("button", { name: "Start poll" }).click();
    await expect(dialog).toHaveCount(0);
    expect(world.pollCreates).toHaveLength(1);
    expect(world.pollCreates[0]).toMatchObject({
      question: "<b>Where</b> to eat?",
      options: ["Nasi lemak", "<i>Roti</i>"],
    });
    expect(world.pollCreates[0]?.closes_at).toBe("2026-12-18T11:00:00.000Z");
    const log = page.getByRole("log");
    const group = log.getByRole("radiogroup", { name: "<b>Where</b> to eat?" });
    await expect(group).toBeVisible();
    await expect(group.getByRole("radio")).toHaveCount(2);
    await expect(log.locator("b, i")).toHaveCount(0);
    // The button returns focus to where it was.
    await expect(page.getByRole("button", { name: "Start a poll" })).toBeFocused();
  });

  test("once the activity has started, 'before the activity starts' is not offered", async ({
    page,
  }) => {
    await mock(page, newWorld());
    await page.clock.setFixedTime(new Date("2026-12-21T10:00:00Z"));
    await page.goto("/chat/Chat1abcde");
    await page.getByRole("button", { name: "Start a poll" }).click();
    const dialog = page.getByRole("dialog", { name: "Start a poll" });
    await expect(dialog.getByRole("radio")).toHaveCount(3);
    await expect(dialog.getByRole("radio", { name: "Before the activity starts" })).toHaveCount(0);
  });

  test("a refusal keeps the dialog and says why; the retry is the same request", async ({
    page,
  }) => {
    const world = newWorld({ pollRefusals: [{ status: 409, code: "POLL_LIMIT_REACHED" }] });
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await page.getByRole("button", { name: "Start a poll" }).click();
    const dialog = page.getByRole("dialog", { name: "Start a poll" });
    await dialog.getByRole("textbox", { name: "Question" }).fill("Tea?");
    await dialog.getByRole("textbox", { name: "Option 1" }).fill("Tea");
    await dialog.getByRole("textbox", { name: "Option 2" }).fill("Kopi");
    await dialog.getByRole("button", { name: "Start poll" }).click();
    await expect(dialog.getByRole("alert")).toContainText("already has 5 open polls");
    await dialog.getByRole("button", { name: "Start poll" }).click();
    await expect(dialog).toHaveCount(0);
    expect(world.pollCreates).toHaveLength(2);
    expect(world.pollCreates[1]?.client_message_id).toBe(world.pollCreates[0]?.client_message_id);
  });

  test("vote, change and withdraw; the counts follow the answers", async ({ page }) => {
    const world = newWorld();
    world.messages.push(poll());
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    const group = page.getByRole("radiogroup", { name: "Where do we eat after the game?" });
    await expect(group.getByRole("radio", { checked: true })).toHaveCount(0);
    await expect(page.getByText("Total votes: 3")).toBeVisible();
    await group.getByRole("radio", { name: /Roti canai/ }).check();
    await expect(group.getByRole("radio", { name: /Roti canai/ })).toBeChecked();
    await expect(page.getByText("Total votes: 4")).toBeVisible();
    await group.getByRole("radio", { name: /Teh tarik/ }).check();
    await expect(group.getByRole("radio", { name: /Teh tarik/ })).toBeChecked();
    await expect(page.getByText("Total votes: 4")).toBeVisible();
    await page.getByRole("button", { name: "Withdraw my vote" }).click();
    await expect(group.getByRole("radio", { checked: true })).toHaveCount(0);
    await expect(page.getByText("Total votes: 3")).toBeVisible();
    await expect(page.getByRole("button", { name: "Withdraw my vote" })).toHaveCount(0);
    expect(world.votes.map((vote) => vote.method)).toEqual(["PUT", "PUT", "DELETE"]);
    expect(world.votes[1]?.option).toBe(OPTIONS[2].id);
  });

  test("a live count update applies once, and an older one is ignored", async ({ page }) => {
    const world = newWorld();
    const message = poll({ revision: 3 });
    world.messages.push(message);
    await mock(page, world);
    const sockets = await socket(page);
    await page.goto("/chat/Chat1abcde");
    await expect(page.getByText("Total votes: 3")).toBeVisible();
    await expect.poll(() => sockets.length).toBe(1);
    pollUpdated(sockets, "poll-4", message, 4, [3, 1, 1]);
    await expect(page.getByText("Total votes: 5")).toBeVisible();
    pollUpdated(sockets, "poll-old", message, 3, [0, 0, 0]);
    pollUpdated(sockets, "poll-same", message, 4, [0, 0, 0]);
    // Nothing to wait for: a later event proves the earlier ones were handled.
    pollUpdated(sockets, "poll-5", message, 5, [3, 2, 1]);
    await expect(page.getByText("Total votes: 6")).toBeVisible();
    await expect(page.getByText("Total votes: 0")).toHaveCount(0);
  });

  test("a closed poll keeps its result and cannot be voted in", async ({ page }) => {
    const world = newWorld();
    world.messages.push(poll({ closed: true, mine: 0, closesAt: "2026-12-12T00:00:00Z" }));
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await expect(page.getByText("This poll is closed.")).toBeVisible();
    for (const radio of await page.getByRole("radio").all()) await expect(radio).toBeDisabled();
    await expect(page.getByRole("radio", { name: /Nasi lemak/ })).toBeChecked();
    await expect(page.getByRole("button", { name: "Withdraw my vote" })).toHaveCount(0);
  });

  test("at the deadline the card reads the room again and closes", async ({ page }) => {
    const world = newWorld();
    world.messages.push(poll({ closesAt: new Date(Date.now() + 2_500).toISOString() }));
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await expect(page.getByText(/^Closes /)).toBeVisible();
    await expect(page.getByRole("radio", { name: /Nasi lemak/ })).toBeEnabled();
    await expect(page.getByText("This poll is closed.")).toBeVisible({ timeout: 8_000 });
    await expect(page.getByRole("radio", { name: /Nasi lemak/ })).toBeDisabled();
  });

  test("voting just after it closed says so and shows the closed card", async ({ page }) => {
    const world = newWorld({ pollRefusals: [{ status: 409, code: "POLL_CLOSED" }] });
    world.messages.push(poll());
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    const roti = page.getByRole("radio", { name: /Roti canai/ });
    // click, not check(): the card marks the choice at once and clears it when the server
    // refuses, so check()'s own "is it checked now?" passed only if it ran before the 409 came.
    await roti.click();
    await expect(
      page.getByRole("alert").filter({ hasText: "This poll has closed." }),
    ).toBeVisible();
    await expect(roti).not.toBeChecked();
    await expect(page.getByText("Total votes: 3")).toBeVisible();
    expect(world.votes.map((vote) => vote.method)).toEqual(["PUT"]);
  });

  test("a read-only chat shows its polls frozen", async ({ page }) => {
    const world = newWorld({ readOnly: true, status: "cancelled", reason: "Rain" });
    world.messages.push(poll({ mine: 1 }));
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await expect(page.getByText("This poll is closed.")).toBeVisible();
    await expect(page.getByRole("radio", { name: /Roti canai/ })).toBeChecked();
    for (const radio of await page.getByRole("radio").all()) await expect(radio).toBeDisabled();
    await expect(page.getByRole("button", { name: "Start a poll" })).toHaveCount(0);
  });

  test("the list previews a poll as 'Poll: question', as text", async ({ page }) => {
    const world = newWorld({ unread: 1 });
    world.messages.push(poll({ question: "<b>Eat</b> where?" }));
    await mock(page, world);
    await page.goto("/chat");
    const list = page.getByRole("complementary", { name: "Messages" });
    await expect(list.getByText("Poll: <b>Eat</b> where?")).toBeVisible();
    await expect(list.locator("b")).toHaveCount(0);
  });

  test("keyboard: the dialog opens from the box, options are a radio group, Escape closes", async ({
    page,
  }) => {
    const world = newWorld();
    world.messages.push(poll());
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    const start = page.getByRole("button", { name: "Start a poll" });
    await start.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Start a poll" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Question" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(start).toBeFocused();
    // Arrow keys move through the options and vote as native radios do.
    await page.getByRole("radio", { name: /Nasi lemak/ }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("radio", { name: /Roti canai/ })).toBeChecked();
    await expect
      .poll(() => world.votes.at(-1))
      .toMatchObject({ method: "PUT", option: OPTIONS[1].id });
  });
});

for (const [locale, words] of [
  [
    "zh-CN",
    {
      start: "发起投票",
      title: "发起投票",
      total: "总票数：3",
      closes: /^截止 /,
      closed: "投票已截止。",
      preview: "投票：Where do we eat after the game?",
      withdraw: "撤回我的投票",
    },
  ],
  [
    "ms",
    {
      start: "Mulakan undian",
      title: "Mulakan undian",
      total: "Jumlah undi: 3",
      closes: /^Tamat /,
      closed: "Undian ini sudah ditutup.",
      preview: "Undian: Where do we eat after the game?",
      withdraw: "Tarik balik undi saya",
    },
  ],
] as const) {
  test.describe(`polls in ${locale}`, () => {
    test.use({ locale, viewport: { width: 1440, height: 1500 } });
    test("dialog, card, deadline, withdraw and list preview", async ({ page }) => {
      const world = newWorld();
      world.messages.push(poll({ mine: 0, closesAt: "2030-12-20T13:00:00Z" }));
      await mock(page, world);
      await page.goto("/chat");
      await expect(
        page.getByRole("complementary").getByText(words.preview, { exact: true }),
      ).toBeVisible();
      await page.goto("/chat/Chat1abcde");
      await expect(page.getByText(words.total)).toBeVisible();
      await expect(page.getByText(words.closes)).toBeVisible();
      await expect(page.getByRole("button", { name: words.withdraw })).toBeVisible();
      await page.getByRole("button", { name: words.start }).click();
      await expect(page.getByRole("dialog", { name: words.title })).toBeVisible();
      await page.keyboard.press("Escape");
      world.readOnly = true;
      world.status = "cancelled";
      await page.reload();
      await expect(page.getByText(words.closed)).toBeVisible();
    });
  });
}

for (const [locale, words] of [
  [
    "zh-CN",
    {
      cancelled: "这场活动已取消。",
      reason: "原因：场地被淹",
      deleted: "已注销用户",
      hostedBy: "主办人 已注销用户",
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
      hostedBy: "Dianjurkan oleh Pengguna dipadam",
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
      world.hostDeleted = true;
      world.reason = locale === "zh-CN" ? "场地被淹" : "Gelanggang banjir";
      world.messages.push(notice("cancelled", "2026-12-12T00:00:00Z"));
      await page.reload();
      // The list beside the room previews the same sentence, so look in the room.
      await expect(log.getByText(words.cancelled)).toBeVisible();
      await expect(page.getByText(words.reason)).toBeVisible();
      // In the header of the room. Nobody else has a link to their profile, deleted or not.
      await expect(page.getByText(words.hostedBy)).toBeVisible();
      await expect(page.getByRole("main").locator('a[href^="/u/"]')).toHaveCount(0);
    });
  });
}

for (const scheme of ["light", "dark"] as const) {
  for (const muted of [false, true]) {
    test(`the unread count of ${muted ? "a muted" : "an unmuted"} chat stands out, also when selected, in ${scheme}`, async ({
      page,
    }) => {
      // Tall enough to hold the whole room: the list only renders what is in view.
      await page.setViewportSize({ width: 1440, height: 1500 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await mock(page, newWorld({ unread: 3, mutedUntil: muted ? "2126-01-01T00:00:00Z" : null }));
      const row = page.getByRole("link", { name: /Doubles night/ });
      const badge = row.getByLabel("3 unread");
      for (const url of ["/chat", "/chat/Chat1abcde"]) {
        await page.goto(url);
        await expect(badge).toBeVisible();
        await expect(page.locator('a[href^="/chat/"][aria-current="page"]')).toHaveCount(
          url === "/chat" ? 0 : 1,
        );
        const colours = await painted(badge);
        expect(colours.text, url).toBeGreaterThanOrEqual(4.5);
        // A muted chat keeps the quieter outline; the others are filled.
        expect(muted ? colours.border : colours.fill, url).toBeGreaterThanOrEqual(3);
        if (muted) expect(colours.fill, url).toBe(1);
      }
      // The Host label is a quiet label, not a count.
      const host = page.getByRole("log").getByText("Host", { exact: true });
      expect((await painted(host)).fill).toBeLessThan(2);
    });
  }
}

test("a notice keeps the side margins of a message on a phone and its width on a desktop", async ({
  page,
}) => {
  await mock(
    page,
    newWorld({
      messages: [
        text(VIEWER, "Ada Lovelace", false, "On my way ".repeat(30), "2026-12-11T03:00:00Z"),
        notice("time_changed", "2026-12-11T04:00:00Z", {
          starts_at: "2026-12-20T10:00:00Z",
          ends_at: "2026-12-20T12:00:00Z",
        }),
      ],
    }),
  );
  const log = page.getByRole("log", { name: "Conversation" });
  const edges = async (element: Locator) => {
    const [box, room] = await Promise.all([element.boundingBox(), log.boundingBox()]);
    if (!box || !room) throw new Error("not on screen");
    return {
      left: Math.round(box.x - room.x),
      right: Math.round(room.x + room.width - box.x - box.width),
      width: Math.round(box.width),
    };
  };
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/chat/Chat1abcde");
  const said = log.getByText("The time changed to", { exact: false });
  await expect(said).toBeVisible();
  expect((await edges(log.getByText("On my way", { exact: false }))).right).toBe(16);
  expect(await edges(said)).toMatchObject({ left: 16, right: 16 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await edges(said)).width).toBe(448);
});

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

  test("Enter adds a line and the button sends", async ({ page }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await linesThenSend(page, world);
  });
});

test.describe("touch tablet", () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });
  test("Enter adds a line and the button sends", async ({ page }) => {
    const world = newWorld();
    await mock(page, world);
    await page.goto("/chat/Chat1abcde");
    await linesThenSend(page, world);
  });
});

/** Review screenshots of what the test shows, light and dark: CHAT_SCREENSHOTS names a folder. */
async function shots(page: Page, name: string) {
  if (!process.env.CHAT_SCREENSHOTS) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await waitForFiniteAnimations(page);
    const width = page.viewportSize()?.width;
    await page.screenshot({
      path: `${process.env.CHAT_SCREENSHOTS}/chat-${name}-${width}-${colorScheme}.png`,
    });
  }
}

/** Two lines with Enter, then the button: one message, and nothing sent on the way. */
async function linesThenSend(page: Page, world: World) {
  const box = page.getByRole("textbox", { name: "Message" });
  await expect(box).toHaveAttribute("enterkeyhint", "enter");
  await expect(page.getByText("Enter to send", { exact: false })).toHaveCount(0);
  await box.fill("line one");
  await box.press("Enter");
  await box.pressSequentially("line two");
  await expect(box).toHaveValue("line one\nline two");
  expect(world.sends).toHaveLength(0);
  await shots(page, "two-lines");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect.poll(() => world.sends.map(({ body }) => body)).toEqual(["line one\nline two"]);
  await expect(box).toHaveValue("");
}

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
        await waitForFiniteAnimations(page);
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

for (const [name, viewport] of [
  ["phone", { width: 390, height: 800 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`axe: polls (dialog, open, voted, closed) at ${name} in ${scheme}`, async ({ page }) => {
      const world = newWorld();
      world.messages.push(poll({ mine: 1, closesAt: "2030-12-20T13:00:00Z" }));
      world.messages.push(poll({ question: "Last week's result", closed: true, mine: 0 }));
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
      await page.goto("/chat/Chat1abcde");
      await expect(page.getByRole("radiogroup").first()).toBeVisible();
      await check("poll cards");
      await page.getByRole("button", { name: "Start a poll" }).click();
      await expect(page.getByRole("dialog", { name: "Start a poll" })).toBeVisible();
      await page.getByRole("button", { name: "Start poll" }).click();
      await expect(page.getByText("Give 2 to 6 different options.")).toBeVisible();
      await check("dialog with errors");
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

/*
 * Poll screenshots (SCREENSHOTS=1), same sizes and languages as above: the start dialog (empty,
 * then filled in), a poll not yet voted in, voted in, closed, in a read-only chat, and the list
 * with the poll as its preview. Files: chat-poll-<locale>-<size>-<scheme>-<n>-<name>.png.
 */
for (const locale of ["en", "zh-CN", "ms"] as const) {
  test.describe(`poll screenshots ${locale}`, () => {
    test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");
    test.use({ locale });
    const question = {
      en: "Where do we eat after the game?",
      "zh-CN": "打完球去哪里吃饭？",
      ms: "Kita nak makan di mana lepas main?",
    }[locale];
    const words = {
      en: { start: "Start a poll", q: "Question", o: "Option", poll: "Start poll" },
      "zh-CN": { start: "发起投票", q: "问题", o: "选项", poll: "发起投票" },
      ms: { start: "Mulakan undian", q: "Soalan", o: "Pilihan", poll: "Mulakan undian" },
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
              path: path.join(dir, `chat-poll-${locale}-${name}-${scheme}-${label}.png`),
            });
          const world = newWorld({ unread: 1 });
          // A short room with the poll last, so the poll is on screen at phone size.
          world.messages = world.messages.slice(0, 2);
          const open = poll({ question, closesAt: "2030-12-20T13:00:00Z" });
          world.messages.push(open);
          await page.setViewportSize(viewport);
          await page.emulateMedia({ colorScheme: scheme });
          await mock(page, world);
          await page.goto("/chat");
          await expect(page.getByRole("link", { name: /Doubles night/ })).toBeVisible();
          await shot("1-list-preview");
          await page.goto("/chat/Chat1abcde");
          await expect(page.getByRole("radiogroup")).toBeVisible();
          await page.waitForTimeout(400);
          await shot("2-not-voted");
          await page.getByRole("radio").nth(1).click();
          await expect(page.getByRole("radio").nth(1)).toBeChecked();
          await page.waitForTimeout(300);
          await shot("3-voted");
          await page.getByRole("button", { name: words.start }).click();
          await page.waitForTimeout(400);
          await shot("4-dialog-empty");
          const dialog = page.getByRole("dialog");
          await dialog.getByRole("textbox", { name: words.q }).fill(question);
          await dialog.getByRole("textbox", { name: `${words.o} 1` }).fill("Nasi lemak");
          await dialog.getByRole("textbox", { name: `${words.o} 2` }).fill("Roti canai");
          await dialog.getByRole("radio").nth(1).check();
          await shot("5-dialog-filled");
          await page.keyboard.press("Escape");
          // Closed: the deadline passes on the server.
          const state = open.poll as { closes_at: string };
          state.closes_at = "2026-12-12T00:00:00Z";
          await page.reload();
          await expect(page.getByRole("radio").first()).toBeDisabled();
          await page.waitForTimeout(300);
          await shot("6-closed");
          world.readOnly = true;
          world.status = "cancelled";
          world.reason = "Court flooded";
          world.messages.push(notice("cancelled", "2026-12-12T00:00:00Z"));
          (open.poll as { closes_at: string | null }).closes_at = null;
          (open.poll as { closed: boolean }).closed = false;
          await page.reload();
          await expect(page.getByRole("radio").first()).toBeDisabled();
          await page.waitForTimeout(300);
          await shot("7-read-only");
        });
      }
    }
  });
}

test("Back closes the group details of a narrow room, and a reload opens them again", async ({
  page,
}) => {
  await mock(page, newWorld());
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoFromOutside(page, "/chat/Chat1abcde");
  await expectBackCloses(page, {
    dialog: page.getByRole("dialog", { name: "Group details" }),
    open: () => page.getByRole("button", { name: "Group details" }).click(),
    param: "open=info",
  });
});

test("Back closes a new poll, and asks before an unsent one is lost", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
  const world = newWorld();
  await mock(page, world);
  const dialog = page.getByRole("dialog", { name: "Start a poll" });
  const open = () => page.getByRole("button", { name: "Start a poll" }).click();
  await gotoFromOutside(page, "/chat/Chat1abcde");
  await expectBackCloses(page, { dialog, open });

  await gotoFromOutside(page, "/chat/Chat1abcde");
  const asked = dialog.getByRole("textbox", { name: "Question" });
  await expectQuestion(page, {
    dialog,
    open,
    change: () => asked.fill("Eat where?"),
    kept: () => expect(asked).toHaveValue("Eat where?"),
    cancel: dialog.getByRole("button", { name: "Cancel" }),
  });
  expect(world.pollCreates).toEqual([]);
});

test("leaving from the group details of a narrow room goes to the list, and Back leaves no window", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
  const world = newWorld();
  await mock(page, world);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoFromOutside(page, "/chat/Chat1abcde");
  await page.getByRole("button", { name: "Group details" }).click();
  const details = page.getByRole("dialog", { name: "Group details" });
  await details.getByRole("button", { name: "Leave activity" }).click();
  const question = page.getByRole("dialog", { name: "Leave this activity?" });
  await page.goBack();
  await expect(question).toHaveCount(0);
  await expect(details).toBeVisible();
  expect(world.cancels).toBe(0);

  await details.getByRole("button", { name: "Leave activity" }).click();
  await question.getByRole("button", { name: /Leave/ }).last().click();
  await expect.poll(() => world.cancels).toBe(1);
  await expect(page).toHaveURL("/chat");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/chat/Chat1abcde");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
