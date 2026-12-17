import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { ActivityRoute } from "./ActivityRoute";

const SELANGOR = "fixture-selangor";
const PJ = "fixture-pj";
const VIEWER = "fixture-viewer";
const HOST = "fixture-host";
const profile = {
  id: VIEWER,
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada",
  bio: null,
  home_area_id: PJ,
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};
const regions = [
  { id: SELANGOR, parent_id: null, level: "state", code: "sgr", name: "Selangor", sort_order: 1 },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
];
const badminton = {
  id: "cat-badminton",
  code: "badminton",
  name: "Badminton",
  icon: "feather",
  cover_color_key: "green",
  is_pilot: true,
  is_outdoor: false,
  is_team_based: false,
  sort_order: 1,
};
const ADDRESS = "Jalan SS 2/24, Petaling Jaya";
const MAPS = "https://www.google.com/maps/search/?api=1&query=SS2+hall%2C+Jalan+SS+2%2F24";

type Overrides = Partial<Record<string, unknown>> & { member?: boolean };

/** The server's `viewer` (T-W3.02): role, allowed actions, why not, and the viewer's RSVP. */
function viewer(
  role: string,
  actions: string[] = [],
  rsvpStatus: string | null = null,
  extra: { join_blocked?: string | null; offer_expires_at?: string | null } = {},
) {
  return {
    role,
    actions,
    join_blocked: extra.join_blocked ?? null,
    rsvp: rsvpStatus
      ? {
          id: "fixture-rsvp",
          status: rsvpStatus,
          version: 2,
          queued_at: "2099-12-01T00:00:00Z",
          offer_expires_at: extra.offer_expires_at ?? null,
        }
      : null,
  };
}

function activity({ member = false, ...overrides }: Overrides = {}) {
  return {
    id: "fixture-activity",
    public_slug: "Ab3dE5gH7j",
    organiser_id: HOST,
    organiser_name: "Mei Ling",
    visibility: "public",
    payment_note: null,
    category_id: badminton.id,
    title: "Doubles night, intermediate",
    description: "Shuttles provided.\nBring indoor shoes.",
    // Saturday 19 Dec 2099, 20:00 to 22:00 in Kuala Lumpur: always in the future.
    starts_at: "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    waitlist_capacity: 4,
    fee_minor_units: 1200,
    currency: "MYR",
    skill_min: 2,
    skill_max: 4,
    status: "published",
    version: 1,
    cancelled_at: null,
    confirmed_count: 3,
    waitlist_count: 0,
    viewer: viewer("visitor", ["join"]),
    venue: {
      id: "fixture-venue",
      name: "SS2 hall",
      area_id: PJ,
      address: member ? ADDRESS : null,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: member ? "exact" : "area",
      maps_url: member ? MAPS : null,
    },
    ...overrides,
  };
}

function backend({ body = activity() as unknown, status = 200 } = {}) {
  const calls = { activity: 0, rsvpQueries: [] as URL[] };
  server.use(
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [badminton] })),
    http.get("*/api/v1/activities/:reference", () => {
      calls.activity += 1;
      return HttpResponse.json(body as object, { status });
    }),
    http.get("*/api/v1/users/me/rsvps", ({ request }) => {
      calls.rsvpQueries.push(new URL(request.url));
      return HttpResponse.json({ items: [], next_cursor: null });
    }),
  );
  return calls;
}

function renderPage(slug = "Ab3dE5gH7j", state?: unknown) {
  const router = createMemoryRouter(
    [
      { path: "/a/:slug", element: <ActivityRoute /> },
      { path: "/", element: <h1>For You page</h1> },
    ],
    { initialEntries: [{ pathname: `/a/${slug}`, state }] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, profile);
  return renderWithProviders(<RouterProvider router={router} />, client);
}

const place = () => screen.queryByRole("region", { name: "Your place" });

describe("ActivityRoute", () => {
  afterEach(() => {
    initI18n("en");
    vi.useRealTimers();
  });

  it("shows the facts, seats, price and host to a visitor without the address", async () => {
    const calls = backend();
    renderPage();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Doubles night, intermediate" }),
    ).toBeInTheDocument();
    const facts = screen.getByRole("list", { name: "Details" });
    expect(within(facts).getByText("Sat, 19 Dec")).toBeInTheDocument();
    expect(within(facts).getByText("20:00 – 22:00")).toBeInTheDocument();
    expect(within(facts).getByText("SS2 hall")).toBeInTheDocument();
    expect(
      await within(facts).findByText("Selangor · Petaling Jaya · Approximate area"),
    ).toBeInTheDocument();
    expect(
      within(facts).getByText("The address is shown once you have a place."),
    ).toBeInTheDocument();
    expect(within(facts).getByText("Levels 2 to 4")).toBeInTheDocument();
    expect(screen.queryByText(ADDRESS)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open in Maps/ })).not.toBeInTheDocument();

    const side = screen.getByRole("complementary", { name: "Spots and price" });
    expect(within(side).getByText("RM 12")).toBeInTheDocument();
    expect(within(side).getByText("3 / 8 going")).toBeInTheDocument();
    expect(within(side).getByText("Spots left: 5")).toBeInTheDocument();
    expect(within(side).getByText("Needs 1 more to go ahead")).toBeInTheDocument();
    expect(within(side).getByText("Waitlist: 0 of 4")).toBeInTheDocument();

    expect(screen.getByText("Hosted by Mei Ling")).toBeInTheDocument();
    expect(screen.getByText(/Shuttles provided\.\s+Bring indoor shoes\./)).toBeInTheDocument();
    // A visitor with seats left gets Join, and no headline (T-W3.02).
    expect(within(place() as HTMLElement).getByRole("button", { name: "Join" })).toBeEnabled();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    // The role comes from the activity itself: no request for the viewer's RSVPs.
    expect(calls.rsvpQueries).toHaveLength(0);
  });

  it("shows a confirmed member the address and a Maps link that opens in a new tab", async () => {
    backend({ body: activity({ member: true, viewer: viewer("member", ["leave"], "confirmed") }) });
    renderPage();

    expect(await screen.findByText(ADDRESS)).toBeInTheDocument();
    const maps = screen.getByRole("link", { name: "Open in Maps" });
    expect(maps).toHaveAttribute("href", MAPS);
    expect(maps).toHaveAttribute("target", "_blank");
    expect(maps).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByText("Approximate area", { exact: false })).not.toBeInTheDocument();
    expect(await screen.findByText("You're in")).toBeInTheDocument();
  });

  it("tells the host they are hosting", async () => {
    backend({
      body: activity({ member: true, viewer: viewer("host", ["manage"], "confirmed") }),
    });
    renderPage();
    expect(
      await within(await screen.findByRole("region", { name: "Your place" })).findByText(
        "You are hosting",
      ),
    ).toBeInTheDocument();
  });

  it("shows an offered place with its deadline and a waitlisted place", async () => {
    backend({
      body: activity({
        member: true,
        viewer: viewer("offered", ["accept_offer", "decline_offer"], "offered", {
          offer_expires_at: "2099-12-18T10:30:00Z",
        }),
      }),
    });
    const first = renderPage();
    expect(
      await screen.findByText("A place is held for you until 18 Dec 2099, 18:30"),
    ).toBeInTheDocument();
    first.unmount();

    backend({ body: activity({ viewer: viewer("waitlisted", ["leave"], "waitlisted") }) });
    renderPage();
    expect(await screen.findByText("You're on the waitlist")).toBeInTheDocument();
    expect(screen.queryByText(ADDRESS)).not.toBeInTheDocument();
  });

  it("marks a full activity and its full waitlist", async () => {
    backend({
      body: activity({
        confirmed_count: 8,
        waitlist_count: 4,
        viewer: viewer("visitor", [], null, { join_blocked: "full" }),
      }),
    });
    renderPage();
    expect(await screen.findByText("Full, and the waitlist is full too.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Join/ })).not.toBeInTheDocument();
    expect(screen.getByText("Full")).toBeInTheDocument();
    expect(screen.getByText("No spots left")).toBeInTheDocument();
    expect(screen.getByText("Waitlist full")).toBeInTheDocument();
    expect(screen.queryByText(/more to go ahead/)).not.toBeInTheDocument();
  });

  it("shows a cancelled activity to a former participant", async () => {
    backend({
      body: activity({
        status: "cancelled",
        cancelled_at: "2099-12-10T00:00:00Z",
        viewer: viewer("visitor", [], null, { join_blocked: "cancelled" }),
      }),
    });
    renderPage();
    expect(await screen.findByText("This activity was cancelled")).toBeInTheDocument();
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
  });

  it("says the activity has ended once its end time has passed", async () => {
    backend({
      body: activity({
        starts_at: "2020-01-04T12:00:00Z",
        ends_at: "2020-01-04T14:00:00Z",
        viewer: viewer("member", [], "confirmed"),
      }),
    });
    renderPage();
    expect(await screen.findByText("This activity has ended")).toBeInTheDocument();
    expect(screen.getByText("Ended")).toBeInTheDocument();
    expect(screen.queryByText("You're in")).not.toBeInTheDocument();
  });

  it("shows a free activity with no waitlist and all levels", async () => {
    backend({
      body: activity({ fee_minor_units: 0, waitlist_capacity: 0, skill_min: 1, skill_max: 5 }),
    });
    renderPage();
    expect(await screen.findByText("Free")).toBeInTheDocument();
    expect(screen.queryByText("per person")).not.toBeInTheDocument();
    expect(screen.getByText("No waitlist")).toBeInTheDocument();
    expect(screen.getByText("All levels")).toBeInTheDocument();
  });

  it("shows not found for an unknown or hidden activity, with a way home", async () => {
    const user = userEvent.setup();
    backend({ body: { error: { code: "ACTIVITY_NOT_FOUND", message: "x" } }, status: 404 });
    renderPage("Zz9yX8wV7u");
    expect(
      await screen.findByRole("heading", { name: "This activity is not available" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Back to For You" }));
    expect(await screen.findByRole("heading", { name: "For You page" })).toBeInTheDocument();
  });

  it("shows a load error and retries", async () => {
    const user = userEvent.setup();
    const calls = backend({ body: { error: { code: "X", message: "x" } }, status: 503 });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this activity.");

    backend({ body: activity() });
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Doubles night, intermediate" }),
    ).toBeInTheDocument();
    expect(calls.activity).toBe(1);
  });

  it("renders the description as text, never as HTML", async () => {
    backend({ body: activity({ description: "<b>bold</b> <img src=x onerror=alert(1)>" }) });
    const { container } = renderPage();
    expect(await screen.findByText("<b>bold</b> <img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(container.querySelector("b, img")).toBeNull();
  });

  it("keeps long Malay and Chinese text in the page", async () => {
    initI18n("ms");
    backend({
      body: activity({
        title: "Badminton beregu malam Jumaat untuk pemain pertengahan di dewan komuniti",
        organiser_name: "Nurul Aisyah binti Abdul Rahman",
      }),
    });
    const malay = renderPage();
    expect(
      await screen.findByText("Dianjurkan oleh Nurul Aisyah binti Abdul Rahman"),
    ).toBeInTheDocument();
    expect(screen.getByText("Perlu 1 lagi untuk diteruskan")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass("break-words");
    malay.unmount();

    initI18n("zh-CN");
    backend({ body: activity({ title: "周五晚上羽毛球双打，中级水平，欢迎新朋友一起来" }) });
    renderPage();
    expect(await screen.findByText("发起人 Mei Ling")).toBeInTheDocument();
    expect(screen.getByText("还差 1 人成局")).toBeInTheDocument();
    expect(await screen.findByText("Selangor · Petaling Jaya · 大致区域")).toBeInTheDocument();
  });
});

const CSRF = "test-csrf-token";

type Sent = { path: string; body: unknown; key: string | null; csrf: string | null };

/**
 * The RSVP endpoints. Each answer is taken in turn from `answers` (the last one repeats); every
 * request is recorded with its body, idempotency key and CSRF header.
 */
function rsvpBackend(answers: { status: number; body: unknown }[]) {
  const sent: Sent[] = [];
  let index = 0;
  const reply = async ({ request }: { request: Request }) => {
    sent.push({
      path: new URL(request.url).pathname,
      body: await request.json(),
      key: request.headers.get("Idempotency-Key"),
      csrf: request.headers.get("X-CSRF-Token"),
    });
    const answer = answers[Math.min(index, answers.length - 1)];
    index += 1;
    return HttpResponse.json(answer.body as object, { status: answer.status });
  };
  server.use(
    http.post("*/api/v1/activities/:id/rsvps", reply),
    http.post("*/api/v1/rsvps/:id/accept", reply),
    http.post("*/api/v1/rsvps/:id/cancel", reply),
  );
  return sent;
}

const booked = (status: string) => ({
  status: 201,
  body: {
    id: "fixture-rsvp",
    activity_id: "fixture-activity",
    status,
    version: 1,
    queued_at: "2099-12-01T00:00:00Z",
    offer_expires_at: null,
  },
});
const failure = (status: number, code: string) => ({
  status,
  body: { error: { code, message: code } },
});

describe("ActivityRoute actions (T-W3.02)", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    initI18n("en");
  });

  it("joins with where the page was opened from and a fresh key, then refetches", async () => {
    const user = userEvent.setup();
    const calls = backend();
    const sent = rsvpBackend([booked("confirmed")]);
    renderPage("Ab3dE5gH7j", { source: "for_you", impressionId: "fixture-impression" });

    await user.click(await screen.findByRole("button", { name: "Join" }));
    const message = await screen.findByRole("status", { name: "" });
    await waitFor(() => expect(message).toHaveTextContent("You're in. See you there."));
    expect(message).toHaveFocus();
    expect(sent).toEqual([
      {
        path: "/api/v1/activities/fixture-activity/rsvps",
        body: { version: 1, source: "for_you", impression_id: "fixture-impression" },
        key: expect.stringMatching(/^[A-Za-z0-9._:-]{1,128}$/) as string,
        csrf: CSRF,
      },
    ]);
    await waitFor(() => expect(calls.activity).toBe(2));
  });

  it("sends `other` and no impression when the page was opened without history state", async () => {
    const user = userEvent.setup();
    backend();
    const sent = rsvpBackend([booked("waitlisted")]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Join" }));
    expect(await screen.findByText("You're on the waitlist.")).toBeInTheDocument();
    expect(sent[0]?.body).toEqual({ version: 1, source: "other", impression_id: null });
  });

  it("offers the waitlist with its length when the activity is full", async () => {
    const user = userEvent.setup();
    backend({
      body: activity({
        confirmed_count: 8,
        waitlist_count: 2,
        viewer: viewer("visitor", ["join_waitlist"]),
      }),
    });
    const sent = rsvpBackend([booked("waitlisted")]);
    renderPage("Ab3dE5gH7j", { source: "explore" });

    expect(await screen.findByText("2 waiting")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Join the waitlist" }));
    expect(await screen.findByText("You're on the waitlist.")).toBeInTheDocument();
    expect(sent[0]?.body).toEqual({ version: 1, source: "explore", impression_id: null });
  });

  it.each([
    ["ACTIVITY_FULL", 409, "This activity just filled up."],
    ["WAITLIST_FULL", 409, "The waitlist is full."],
    ["RSVP_TIME_CONFLICT", 409, "You're already in another activity at this time."],
    ["ACTIVITY_CANCELLED", 409, "This activity was cancelled."],
    ["EMAIL_NOT_VERIFIED", 403, "Verify your email before joining."],
    ["STALE_ACTIVITY_VERSION", 409, "This activity just changed. Check the details and try again."],
    ["PERMISSION_DENIED", 403, "You can't do that for this activity."],
    ["SOMETHING_NEW", 409, "Something went wrong. Try again."],
  ])("shows %s as its own message and moves focus to it", async (code, status, text) => {
    const user = userEvent.setup();
    const calls = backend();
    rsvpBackend([failure(status, code)]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Join" }));
    const message = await screen.findByText(text);
    expect(message).toHaveFocus();
    // Never optimistic: the page refetches and shows the server's state.
    await waitFor(() => expect(calls.activity).toBe(2));
  });

  it("starts a new attempt once when the server already saw the key", async () => {
    const user = userEvent.setup();
    backend();
    const sent = rsvpBackend([failure(422, "VALIDATION_FAILED"), booked("confirmed")]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Join" }));
    expect(await screen.findByText("You're in. See you there.")).toBeInTheDocument();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.key).not.toBe(sent[0]?.key);
  });

  it("reuses the key to retry an attempt that got no clear answer", async () => {
    const user = userEvent.setup();
    backend();
    const sent = rsvpBackend([failure(503, "UNAVAILABLE"), booked("confirmed")]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Join" }));
    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByText("You're in. See you there.")).toBeInTheDocument();
    expect(sent.map((request) => request.key)).toEqual([sent[0]?.key, sent[0]?.key]);
  });

  it("asks before leaving; staying returns focus, leaving cancels with the RSVP's version", async () => {
    const user = userEvent.setup();
    backend({ body: activity({ member: true, viewer: viewer("member", ["leave"], "confirmed") }) });
    const sent = rsvpBackend([{ status: 200, body: { ...booked("cancelled").body } }]);
    renderPage();

    const leave = await screen.findByRole("button", { name: "Leave" });
    await user.click(leave);
    let dialog = await screen.findByRole("dialog", { name: "Leave this activity?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep my place" }));
    await waitFor(() => expect(leave).toHaveFocus());
    expect(sent).toHaveLength(0);

    await user.click(leave);
    dialog = await screen.findByRole("dialog", { name: "Leave this activity?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave" }));
    expect(await screen.findByText("You left this activity.")).toHaveFocus();
    expect(sent).toEqual([
      { path: "/api/v1/rsvps/fixture-rsvp/cancel", body: { version: 2 }, key: null, csrf: CSRF },
    ]);
  });

  it("leaves the waitlist after its own confirmation", async () => {
    const user = userEvent.setup();
    backend({ body: activity({ viewer: viewer("waitlisted", ["leave"], "waitlisted") }) });
    rsvpBackend([{ status: 200, body: { ...booked("cancelled").body } }]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Leave the waitlist" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave the waitlist?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave the waitlist" }));
    expect(await screen.findByText("You left the waitlist.")).toBeInTheDocument();
  });

  it("accepts an offer with a key, and declines one after confirming", async () => {
    const user = userEvent.setup();
    const until = new Date(Date.now() + 2 * 3_600_000).toISOString();
    backend({
      body: activity({
        member: true,
        viewer: viewer("offered", ["accept_offer", "decline_offer"], "offered", {
          offer_expires_at: until,
        }),
      }),
    });
    const sent = rsvpBackend([{ status: 200, body: { ...booked("confirmed").body } }]);
    const first = renderPage();

    expect(await screen.findByRole("timer")).toHaveTextContent(/^\d:\d{2}:\d{2} left to accept$/);
    await user.click(screen.getByRole("button", { name: "Accept the place" }));
    expect(await screen.findByText("You're in. See you there.")).toBeInTheDocument();
    expect(sent[0]).toMatchObject({
      path: "/api/v1/rsvps/fixture-rsvp/accept",
      body: { version: 2 },
    });
    expect(sent[0]?.key).toBeTruthy();
    first.unmount();

    renderPage();
    await user.click(await screen.findByRole("button", { name: "Decline" }));
    const dialog = await screen.findByRole("dialog", { name: "Decline this place?" });
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await screen.findByText("You declined the place.")).toBeInTheDocument();
    expect(sent[1]).toMatchObject({ path: "/api/v1/rsvps/fixture-rsvp/cancel", key: null });
  });

  it("says when an offer runs out, hides its buttons and refetches", async () => {
    // Long enough for the page to load under a busy test run, short enough to wait for.
    const until = new Date(Date.now() + 3_000).toISOString();
    const calls = backend({
      body: activity({
        viewer: viewer("offered", ["accept_offer", "decline_offer"], "offered", {
          offer_expires_at: until,
        }),
      }),
    });
    renderPage();

    expect(await screen.findByRole("button", { name: "Accept the place" })).toBeInTheDocument();
    expect(
      await screen.findByText("This offer has ended. Checking your place…", {}, { timeout: 8_000 }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Accept the place" })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(calls.activity).toBeGreaterThan(1));
  });

  it("tells an unverified visitor to verify their email, with a link and no Join", async () => {
    backend({
      body: activity({
        viewer: viewer("visitor", [], null, { join_blocked: "email_not_verified" }),
      }),
    });
    renderPage();
    expect(await screen.findByText("Verify your email to join.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Verify your email" })).toHaveAttribute(
      "href",
      "/verify-email",
    );
    expect(screen.queryByRole("button", { name: "Join" })).not.toBeInTheDocument();
  });

  it("explains a level outside the range", async () => {
    backend({ body: activity({ viewer: viewer("visitor", [], null, { join_blocked: "level" }) }) });
    renderPage();
    expect(
      await screen.findByText("This activity is for a different level than yours."),
    ).toBeInTheDocument();
  });

  it("gives the host Manage, disabled and explained, and no Leave", async () => {
    backend({
      body: activity({ member: true, viewer: viewer("host", ["manage"], "confirmed") }),
    });
    renderPage();
    const manage = await screen.findByRole("button", { name: "Manage" });
    expect(manage).toBeDisabled();
    expect(manage).toHaveAccessibleDescription(
      "Host tools for this activity arrive in a later update.",
    );
    expect(screen.queryByRole("button", { name: /Leave/ })).not.toBeInTheDocument();
  });

  it("shows the buttons in Chinese and Malay", async () => {
    initI18n("zh-CN");
    backend();
    const chinese = renderPage();
    expect(await screen.findByRole("button", { name: "加入" })).toBeInTheDocument();
    chinese.unmount();

    initI18n("ms");
    backend();
    renderPage();
    expect(await screen.findByRole("button", { name: "Sertai" })).toBeInTheDocument();
  });
});
