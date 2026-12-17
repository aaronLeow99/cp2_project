import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

// The activity page (T-W2.06) and its actions (T-W3.02) with a mocked backend (page.route).
const AREA = "00000000-0000-4000-8000-000000000020";
const STATE = "00000000-0000-4000-8000-000000000021";
const VIEWER = "00000000-0000-4000-8000-000000000001";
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
const regions = [
  { id: STATE, parent_id: null, level: "state", code: "kl", name: "Kuala Lumpur", sort_order: 0 },
  { id: AREA, parent_id: STATE, level: "area", code: "cheras", name: "Cheras", sort_order: 0 },
];
const badminton = {
  id: "00000000-0000-4000-8000-000000000031",
  code: "badminton",
  name: "badminton",
  icon: "feather",
  cover_color_key: "green",
  is_pilot: true,
  is_outdoor: false,
  is_team_based: false,
  sort_order: 1,
};
const ADDRESS = "Dewan Komuniti Cheras, Jalan Cheras 9, 56100 Kuala Lumpur";
const MAPS = "https://www.google.com/maps/search/?api=1&query=Cheras+community+hall";

/** What the mocked server says about the viewer (`ActivityView.viewer`, T-W3.02). */
type World = {
  role: "host" | "member" | "offered" | "waitlisted" | "visitor";
  actions: string[];
  joinBlocked?: string | null;
  rsvpStatus?: string | null;
  offerUntil?: string | null;
  confirmed?: number;
  waiting?: number;
  /** The answer to each join, accept or cancel. */
  answer?: { status: number; json: unknown };
  /** How the world changes once an RSVP request is answered (what the refetch then shows). */
  after?: Partial<World>;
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
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: "Mei Ling",
    status: "published",
    starts_at: "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    skill_min: 2,
    skill_max: 4,
    fee_minor_units: 1200,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: world.confirmed ?? 3,
    waitlist_count: world.waiting ?? 0,
    cancelled_at: null,
    version: 1,
    viewer: {
      role: world.role,
      actions: world.actions,
      join_blocked: world.joinBlocked ?? null,
      rsvp: world.rsvpStatus
        ? {
            id: RSVP_ID,
            status: world.rsvpStatus,
            version: 2,
            queued_at: "2099-12-01T00:00:00Z",
            offer_expires_at: world.offerUntil ?? null,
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
    route.fulfill({ json: { items: [badminton] } }),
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
  await expect(page.getByText("You're in")).toBeVisible();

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

test("a visitor joins from For You with the source, the impression and a key", async ({ page }) => {
  const world: World = { ...VISITOR, after: { ...MEMBER } };
  const sent = await mockBackend(page, world);
  await page.goto("/");
  await page
    .getByRole("region", { name: "Picked for you" })
    .getByRole("link", { name: /Doubles night/ })
    .click();
  await page.getByRole("button", { name: "Join" }).click();

  const message = page.getByRole("status").filter({ hasText: "You're in. See you there." });
  await expect(message).toBeFocused();
  // The page shows the server's state after a refetch, never an optimistic one.
  await expect(page.getByText(ADDRESS)).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave" })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.body).toEqual({ version: 1, source: "for_you", impression_id: IMPRESSION });
  expect(sent[0]?.key).toMatch(KEY);
  // The source never reaches the URL, so a shared link carries no impression.
  await expect(page).toHaveURL(/\/a\/Game1abcde$/);
});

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
  await expect(page.getByText("2 waiting")).toBeVisible();
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByText("You're on the waitlist.")).toBeFocused();
  await expect(page.getByRole("button", { name: "Leave the waitlist" })).toBeVisible();
  expect(sent[0]?.body).toEqual({ version: 1, source: "other", impression_id: null });
});

test("a member leaves by keyboard: the dialog asks first and focus comes back", async ({
  page,
}) => {
  const world: World = { ...MEMBER, after: { ...VISITOR } };
  const sent = await mockBackend(page, world);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/a/Game1abcde");
  const leave = page.getByRole("button", { name: "Leave" });
  await leave.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Leave this activity?" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(leave).toBeFocused();
  expect(sent).toHaveLength(0);

  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Leave" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("You left this activity.")).toBeFocused();
  await expect(page.getByRole("button", { name: "Join" })).toBeVisible();
  expect(sent).toEqual([
    { path: `/api/v1/rsvps/${RSVP_ID}/cancel`, body: { version: 2 }, key: null },
  ]);
});

test("an offer counts down, and at zero says it ended and refetches", async ({ page }) => {
  const world: World = {
    role: "offered",
    actions: ["accept_offer", "decline_offer"],
    rsvpStatus: "offered",
    offerUntil: new Date(Date.now() + 5_000).toISOString(),
  };
  await mockBackend(page, world);
  let reads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/activities/Game1abcde")) reads += 1;
  });
  await page.goto("/a/Game1abcde");
  await expect(page.getByRole("timer")).toHaveText(/^0:0\d left to accept$/);
  await expect(page.getByRole("button", { name: "Accept the place" })).toBeVisible();
  const before = reads;
  // The server's expiry job has not run yet, so the refetch still says "offered": the page says
  // the offer ended and hides its buttons, and never guesses what happened next.
  await expect(page.getByText("This offer has ended. Checking your place…")).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole("button", { name: "Accept the place" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Decline" })).toHaveCount(0);
  await expect.poll(() => reads).toBeGreaterThan(before);
});

test("accepting an offer sends a key; declining asks first", async ({ page }) => {
  const world: World = {
    role: "offered",
    actions: ["accept_offer", "decline_offer"],
    rsvpStatus: "offered",
    offerUntil: new Date(Date.now() + 3_600_000).toISOString(),
  };
  const sent = await mockBackend(page, world);
  await page.goto("/a/Game1abcde");
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByRole("dialog", { name: "Decline this place?" })).toBeVisible();
  await page.getByRole("button", { name: "Keep my place" }).click();
  await page.getByRole("button", { name: "Accept the place" }).click();
  await expect(page.getByText("You're in. See you there.")).toBeFocused();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ path: `/api/v1/rsvps/${RSVP_ID}/accept`, body: { version: 2 } });
  expect(sent[0]?.key).toMatch(KEY);
});

test("each error is its own message and takes focus", async ({ page }) => {
  const world: World = { ...VISITOR };
  await mockBackend(page, world);
  const cases: [World, string, { status: number; json: unknown }, string][] = [
    [VISITOR, "Join", failed(409, "ACTIVITY_FULL"), "This activity just filled up."],
    [VISITOR, "Join", failed(409, "WAITLIST_FULL"), "The waitlist is full."],
    [
      VISITOR,
      "Join",
      failed(409, "RSVP_TIME_CONFLICT"),
      "You're already in another activity at this time.",
    ],
    [VISITOR, "Join", failed(409, "ACTIVITY_CANCELLED"), "This activity was cancelled."],
    [VISITOR, "Join", failed(403, "EMAIL_NOT_VERIFIED"), "Verify your email before joining."],
    [
      VISITOR,
      "Join",
      failed(409, "STALE_ACTIVITY_VERSION"),
      "This activity just changed. Check the details and try again.",
    ],
    [VISITOR, "Join", failed(403, "PERMISSION_DENIED"), "You can't do that for this activity."],
    [
      {
        role: "offered",
        actions: ["accept_offer"],
        rsvpStatus: "offered",
        offerUntil: "2099-12-19T11:00:00Z",
      },
      "Accept the place",
      failed(409, "OFFER_EXPIRED"),
      "This offer has ended.",
    ],
  ];
  for (const [state, button, answer, text] of cases) {
    Object.assign(world, { joinBlocked: null, rsvpStatus: null, offerUntil: null }, state, {
      answer,
    });
    await page.goto("/a/Game1abcde");
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByText(text, { exact: true })).toBeFocused();
  }
});

test("the host gets Manage, disabled; an unverified visitor gets the verify link", async ({
  page,
}) => {
  const world: World = { role: "host", actions: ["manage"], rsvpStatus: "confirmed" };
  await mockBackend(page, world);
  await page.goto("/a/Game1abcde");
  await expect(page.getByText("You are hosting")).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Leave/ })).toHaveCount(0);

  Object.assign(world, {
    role: "visitor",
    actions: [],
    joinBlocked: "email_not_verified",
    rsvpStatus: null,
  });
  await page.reload();
  await expect(page.getByText("Verify your email to join.")).toBeVisible();
  await page.getByRole("link", { name: "Verify your email" }).click();
  await expect(page).toHaveURL(/\/verify-email$/);
});

const OFFERED: World = {
  role: "offered",
  actions: ["accept_offer", "decline_offer"],
  rsvpStatus: "offered",
  offerUntil: "2099-12-19T11:00:00Z",
};

for (const width of [375, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the activity page has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      const world: World = { ...MEMBER };
      await mockBackend(page, world);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      const axe = async () => {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
      };

      // Member, then the leave dialog open.
      await page.goto("/a/Game1abcde");
      await expect(title(page)).toBeVisible();
      await expect(page.getByText("You're in")).toBeVisible();
      await axe();
      await page.getByRole("button", { name: "Leave" }).click();
      await expect(page.getByRole("dialog", { name: "Leave this activity?" })).toBeVisible();
      await axe();

      // An offer with its countdown.
      Object.assign(world, OFFERED);
      await page.reload();
      await expect(page.getByRole("button", { name: "Accept the place" })).toBeVisible();
      await axe();

      // A visitor after a failed join: the error message has focus.
      Object.assign(world, VISITOR, { rsvpStatus: null, answer: failed(409, "ACTIVITY_FULL") });
      await page.reload();
      await page.getByRole("button", { name: "Join" }).click();
      await expect(page.getByText("This activity just filled up.")).toBeFocused();
      await axe();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    });
  }
}
