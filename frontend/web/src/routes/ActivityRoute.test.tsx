import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryObserver } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { privateKey } from "../features/auth/session-cache";
import { stashInvite } from "../features/invites/storage";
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
  code: "sports",
  name: "Sports",
  icon: "trophy",
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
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
  extra: { join_blocked?: string | null; offer_expires_at?: string | null; position?: number } = {},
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
          position: extra.position ?? null,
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
    organiser_hidden: false,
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
    level: "intermediate",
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

/**
 * `asksLevel`: the category asks a joiner for their level (off by default, so joins are direct).
 * The detail says so itself (`asks_level`); the categories list agrees.
 */
function backend({ body = activity() as unknown, status = 200, asksLevel = false } = {}) {
  const calls = { activity: 0, rsvpQueries: [] as URL[] };
  const detail =
    status === 200 && body && typeof body === "object" ? { asks_level: asksLevel, ...body } : body;
  server.use(
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/categories", () =>
      HttpResponse.json({ items: [{ ...badminton, asks_level: asksLevel }] }),
    ),
    http.get("*/api/v1/activities/:reference", () => {
      calls.activity += 1;
      return HttpResponse.json(detail as object, { status });
    }),
    http.get("*/api/v1/users/me/rsvps", ({ request }) => {
      calls.rsvpQueries.push(new URL(request.url));
      return HttpResponse.json({ items: [], next_cursor: null });
    }),
  );
  return calls;
}

function renderPage(slug = "Ab3dE5gH7j", state?: unknown, search = "") {
  const router = createMemoryRouter(
    [
      { path: "/a/:slug", element: <ActivityRoute /> },
      { path: "/", element: <h1>Home page</h1> },
    ],
    { initialEntries: [{ pathname: `/a/${slug}`, search, state }] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, profile);
  return { ...renderWithProviders(<RouterProvider router={router} />, client), client, router };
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

    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "Doubles night, intermediate",
    });
    expect(heading.closest("header")).toHaveTextContent("Sat, 19 Dec");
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
    expect(within(facts).getByText("Intermediate")).toBeInTheDocument();
    expect(screen.queryByText(ADDRESS)).not.toBeInTheDocument();
    // The API sends no meeting point to a visitor, and the page shows no empty line for it.
    expect(screen.queryByText("Meeting point")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open in Maps/ })).not.toBeInTheDocument();

    const summary = screen.getByRole("region", { name: "Activity at a glance" });
    expect(within(summary).getByText("20:00")).toBeInTheDocument();
    expect(within(summary).getByText("3/8")).toBeInTheDocument();
    expect(within(summary).getByText("RM 12")).toBeInTheDocument();
    const side = screen.getByRole("region", { name: "Spots and price" });
    expect(within(side).getByText("Payment details appear after you join.")).toBeInTheDocument();
    expect(within(side).getByText("5 spots left")).toBeInTheDocument();
    expect(screen.getByText("Needs 1 more to go ahead")).toBeInTheDocument();
    expect(within(side).queryByRole("button")).not.toBeInTheDocument();

    expect(screen.getByText("Hosted by Mei Ling")).toBeInTheDocument();
    expect(screen.getByText(/Shuttles provided\.\s+Bring indoor shoes\./)).toBeInTheDocument();
    // The bottom bar: price per person, spots left, and Join (refined-mono Detail footer).
    const bar = place() as HTMLElement;
    expect(within(bar).getByText("RM 12 / person")).toBeInTheDocument();
    expect(within(bar).getByText("5 spots left · You count.")).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Join activity" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeEnabled();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    // The role comes from the activity itself: no request for the viewer's RSVPs.
    expect(calls.rsvpQueries).toHaveLength(0);
  });

  it.each(["draft", "cancelled", "completed"] as const)(
    "keeps the %s activity's summary without a minimum-headcount prompt",
    async (status) => {
      backend({ body: activity({ status, viewer: viewer("host"), fee_minor_units: 0 }) });
      renderPage();
      const summary = await screen.findByRole("region", { name: "Activity at a glance" });
      expect(within(summary).getByText("3/8")).toBeInTheDocument();
      expect(within(summary).getByText("Free")).toBeInTheDocument();
      expect(screen.queryByText(/more to go ahead/)).not.toBeInTheDocument();
    },
  );

  it("shows a confirmed member the address, the payment note and Leave", async () => {
    backend({
      body: activity({
        member: true,
        payment_note: "Pay Mei Ling by DuitNow on the day.",
        meeting_point: "Main entrance, beside the lift",
        viewer: viewer("member", ["leave"], "confirmed"),
      }),
    });
    renderPage();

    expect(await screen.findByText(ADDRESS)).toBeInTheDocument();
    const facts = screen.getByRole("list", { name: "Details" });
    expect(
      within(facts).getByText("Main entrance, beside the lift").closest("li"),
    ).toHaveTextContent("Meeting point");
    const maps = screen.getByRole("link", { name: "Open in Maps" });
    expect(maps).toHaveAttribute("href", MAPS);
    expect(maps).toHaveAttribute("target", "_blank");
    expect(maps).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByText("Approximate area", { exact: false })).not.toBeInTheDocument();
    expect(screen.getByText("Pay Mei Ling by DuitNow on the day.")).toBeInTheDocument();
    const bar = place() as HTMLElement;
    expect(within(bar).getByText("You're in.")).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Leave activity" })).toBeInTheDocument();
  });

  it("shows Manage to the host and keeps the bar in the page", async () => {
    backend({
      body: activity({ member: true, viewer: viewer("host", ["manage"], "confirmed") }),
    });
    renderPage();
    const bar = await screen.findByRole("region", { name: "Your place" });
    expect(await within(bar).findByText("You are hosting")).toBeInTheDocument();
    expect(within(bar).getByRole("link", { name: "Manage" })).toBeInTheDocument();
    expect(bar.className).not.toMatch(/fixed/);
    // A host with no payment note gets no "after you join" hint.
    expect(screen.queryByText("Payment details appear after you join.")).not.toBeInTheDocument();
  });

  it("test_inv13_only the host's own page asks whether too few people may come", async () => {
    const starts = new Date(Date.now() + 5 * 3_600_000).toISOString();
    const ends = new Date(Date.now() + 7 * 3_600_000).toISOString();
    const page = (role: string, actions: string[]) =>
      backend({
        body: activity({
          member: true,
          starts_at: starts,
          ends_at: ends,
          confirmed_count: 6,
          viewer: viewer(role, actions, "confirmed"),
        }),
      });
    let asked = 0;
    const risk = http.get("*/api/v1/activities/fixture-activity/risk", () => {
      asked += 1;
      return HttpResponse.json({ warning: "may_fall_short" });
    });

    page("member", ["leave"]);
    server.use(risk);
    const member = renderPage();
    expect(await screen.findByText("You're in.")).toBeInTheDocument();
    expect(asked).toBe(0);
    member.unmount();

    page("host", ["manage"]);
    server.use(risk);
    renderPage();
    expect(await screen.findByText("You may be short of people on the day.")).toBeInTheDocument();
    expect(asked).toBe(1);
  });

  it("shows an offer with its deadline, and a waitlisted place with its position", async () => {
    backend({
      body: activity({
        member: true,
        viewer: viewer("offered", ["accept_offer", "decline_offer"], "offered", {
          offer_expires_at: "2099-12-18T10:30:00Z",
        }),
      }),
    });
    const first = renderPage();
    expect(await screen.findByText("A spot is yours to claim")).toBeInTheDocument();
    expect(screen.getByText("Reserved until 18 Dec 2099, 18:30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept spot" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline spot" })).toBeInTheDocument();
    first.unmount();

    backend({
      body: activity({
        waitlist_count: 3,
        viewer: viewer("waitlisted", ["leave"], "waitlisted", { position: 3 }),
      }),
    });
    renderPage();
    expect(await screen.findByText("You're on the waitlist · #3")).toBeInTheDocument();
    expect(screen.getByText("5 spots left · 3 waiting")).toBeInTheDocument();
    expect(screen.queryByText(ADDRESS)).not.toBeInTheDocument();
  });

  it("says 1 spot left, not 1 spots", async () => {
    backend({ body: activity({ confirmed_count: 7 }) });
    renderPage();
    expect(await screen.findByText("1 spot left")).toBeInTheDocument();
    expect(
      within(place() as HTMLElement).getByText("1 spot left · You count."),
    ).toBeInTheDocument();
  });

  it("says a full activity with a full waitlist is full, with text and no disabled button", async () => {
    backend({
      body: activity({
        confirmed_count: 8,
        waitlist_count: 4,
        viewer: viewer("visitor", [], null, { join_blocked: "full" }),
      }),
    });
    renderPage();
    expect(await screen.findByText("Full for now")).toBeInTheDocument();
    expect(screen.getByText("The waitlist is full too.")).toBeInTheDocument();
    expect(within(place() as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeEnabled();
    expect(screen.getByText("Full")).toBeInTheDocument();
    expect(screen.getByText("0 spots left · 4 waiting")).toBeInTheDocument();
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
    expect(await screen.findByText("Activity cancelled")).toBeInTheDocument();
    expect(screen.getByText("The host has cancelled this plan.")).toBeInTheDocument();
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
  });

  it("says registration has closed once it started, with a way to Explore", async () => {
    backend({
      body: activity({ viewer: viewer("visitor", [], null, { join_blocked: "started" }) }),
    });
    renderPage();
    expect(await screen.findByText("Registration has closed")).toBeInTheDocument();
    expect(screen.getByText("Find another plan that works for you.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See other activities" })).toHaveAttribute(
      "href",
      "/explore",
    );
  });

  it("tells somebody the host removed so, with a way to Explore", async () => {
    backend({
      body: activity({ viewer: viewer("visitor", [], null, { join_blocked: "removed" }) }),
    });
    renderPage();
    expect(await screen.findByText("The host removed you from this activity.")).toBeInTheDocument();
    expect(screen.queryByText("Registration has closed")).not.toBeInTheDocument();
    expect(within(place() as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See other activities" })).toHaveAttribute(
      "href",
      "/explore",
    );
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
    expect(screen.queryByText("You're in.")).not.toBeInTheDocument();
  });

  it("shows a free activity with no fee and all levels", async () => {
    backend({
      body: activity({ fee_minor_units: 0, waitlist_capacity: 0, level: "all_levels" }),
    });
    renderPage();
    expect(await screen.findByText("No participation fee.")).toBeInTheDocument();
    expect(screen.queryByText("per person")).not.toBeInTheDocument();
    expect(within(place() as HTMLElement).getByText("Free")).toBeInTheDocument();
    const facts = screen.getByRole("list", { name: "Details" });
    expect(within(facts).getByText("All levels")).toBeInTheDocument();
  });

  it.each([
    ["the host's photo", "/media/cover/court.webp"],
    ["no photo", null],
  ])("has the date, the title and Copy link on a cover with %s", async (_, cover_url) => {
    backend({ body: activity({ cover_url, confirmed_count: 8 }) });
    renderPage();
    const title = await screen.findByRole("heading", { level: 1 });
    const cover = title.closest("header") as HTMLElement;
    expect(cover).toHaveTextContent(/^Copy linkSat, 19 DecDoubles night, intermediate$/);
    // What it is about, its level and that it is full: under the cover, not on it.
    const below = cover.nextElementSibling as HTMLElement;
    await waitFor(() => expect(below).toHaveTextContent(/^SportsIntermediateFull$/));

    const drawing = () => cover.querySelector("[data-placeholder] path");
    if (cover_url) {
      const photo = cover.querySelector("img") as HTMLElement;
      expect(photo).toHaveAttribute("src", cover_url);
      expect(drawing()).toBeNull();
      fireEvent.error(photo);
    }
    await waitFor(() => expect(drawing()).toBeInTheDocument());
    expect(cover.querySelector("img")).toBeNull();
    // The title can be over its middle, so the category's icon is only below the cover.
    expect(cover.querySelector("[data-icon]")).toBeNull();
    expect(below.querySelector("[data-icon='trophy']")).toBeInTheDocument();
  });

  it("shows not found for an unknown or hidden activity, with a way home", async () => {
    const user = userEvent.setup();
    backend({ body: { error: { code: "ACTIVITY_NOT_FOUND", message: "x" } }, status: 404 });
    renderPage("Zz9yX8wV7u");
    expect(
      await screen.findByRole("heading", { name: "This activity is not available" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Back to Home" }));
    expect(await screen.findByRole("heading", { name: "Home page" })).toBeInTheDocument();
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

  it("shows a host who keeps their name private as a role, in three languages", async () => {
    backend({ body: activity({ organiser_name: "Host", organiser_hidden: true }) });
    const english = renderPage();
    expect(await screen.findByText("Host (name kept private)")).toBeInTheDocument();
    expect(screen.queryByText(/Hosted by/)).not.toBeInTheDocument();
    english.unmount();

    initI18n("zh-CN");
    backend({ body: activity({ organiser_name: "Host", organiser_hidden: true }) });
    const chinese = renderPage();
    expect(await screen.findByText("主办人（名字未公开）")).toBeInTheDocument();
    chinese.unmount();

    initI18n("ms");
    backend({ body: activity({ organiser_name: "Host", organiser_hidden: true }) });
    renderPage();
    expect(await screen.findByText("Penganjur (nama tidak didedahkan)")).toBeInTheDocument();
  });

  it.each([
    ["en", "Hosted by Deleted user"],
    ["zh-CN", "主办人 已注销用户"],
    ["ms", "Dianjurkan oleh Pengguna dipadam"],
  ] as const)(
    "calls a host whose account is deleted that in %s, with no link",
    async (locale, by) => {
      initI18n(locale);
      backend({ body: activity({ organiser_name: "Deleted user", organiser_deleted: true }) });
      const { container } = renderPage();
      expect(await screen.findByText(by)).toBeInTheDocument();
      expect(container.querySelector('a[href^="/u/"]')).toBeNull();
    },
  );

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
    expect(screen.getByText("Perlu 1 orang lagi untuk diteruskan")).toBeInTheDocument();
    // In full, and one step smaller below 1024 px because it is long (ui-spec 3.3).
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass("text-h1", "lg:text-display");
    expect(screen.getByRole("heading", { level: 1 }).className).not.toMatch(/truncate|line-clamp/);
    malay.unmount();

    initI18n("zh-CN");
    backend({ body: activity({ title: "周五晚上羽毛球双打，中级水平，欢迎新朋友一起来" }) });
    renderPage();
    expect(await screen.findByText("主办人 Mei Ling")).toBeInTheDocument();
    expect(screen.getByText("还差 1 人成局")).toBeInTheDocument();
    expect(await screen.findByText("Selangor · Petaling Jaya · 大致区域")).toBeInTheDocument();
  });
});

const CSRF = "test-csrf-token";

type Sent = { path: string; body: unknown; key: string | null; csrf: string | null };

/**
 * The RSVP endpoints. Each answer is taken in turn from `answers` (the last one repeats); every
 * request is recorded with its body, idempotency key and CSRF header. Status 0 (`lost`) is a
 * request the server may have applied whose answer never came back.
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
    if (answer.status === 0) return HttpResponse.error();
    return HttpResponse.json(answer.body as object, { status: answer.status });
  };
  server.use(
    http.post("*/api/v1/activities/:id/rsvps", reply),
    http.post("*/api/v1/rsvps/:id/accept", reply),
    http.post("*/api/v1/rsvps/:id/cancel", reply),
    http.put("*/api/v1/rsvps/:id/level", reply),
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
const lost = { status: 0, body: null };
/**
 * The viewer's own RSVPs for the activity, as `GET /users/me/rsvps?activity_id=` answers; the
 * requests are recorded.
 */
function ownRsvps(statuses: (string | Record<string, unknown>)[], status = 200) {
  const asked: URL[] = [];
  server.use(
    http.get("*/api/v1/users/me/rsvps", ({ request }) => {
      asked.push(new URL(request.url));
      return status === 200
        ? HttpResponse.json({
            items: statuses.map((item) =>
              typeof item === "string"
                ? { ...booked(item).body }
                : { ...booked("confirmed").body, ...item },
            ),
            next_cursor: null,
          })
        : HttpResponse.json({ error: { code: "UNAVAILABLE" } }, { status });
    }),
  );
  return asked;
}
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
    sessionStorage.clear();
    initI18n("en");
  });

  /** A toast (T-W3.02): success is a status, an error an alert, and neither takes focus. */
  async function toast(role: "status" | "alert", text: string) {
    const found = await screen.findByText(text, { selector: `[role="${role}"] p` });
    expect(found.closest(`[role="${role}"]`)).not.toContainElement(
      document.activeElement as HTMLElement,
    );
    return found;
  }

  it("joins with where the page was opened from and a fresh key, then refetches", async () => {
    const user = userEvent.setup();
    const calls = backend();
    const sent = rsvpBackend([booked("confirmed")]);
    renderPage("Ab3dE5gH7j", { source: "for_you", impressionId: "fixture-impression" });

    await user.click(await screen.findByRole("button", { name: "Join activity" }));
    await toast("status", "You're in. See you there.");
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

  it("keeps the label and shows the small star while the join is on its way, then one ring", async () => {
    const user = userEvent.setup();
    backend();
    let release = () => {};
    let posts = 0;
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post("*/api/v1/activities/:id/rsvps", async () => {
        posts += 1;
        await held;
        return HttpResponse.json(booked("confirmed").body, { status: 201 });
      }),
    );
    renderPage();
    const busy = await screen.findByRole("button", { name: "Join activity" });
    await user.click(busy);
    await waitFor(() => expect(busy.querySelector("[data-pending-star]")).not.toBeNull());
    expect(busy).toHaveAccessibleName("Join activity");
    // Stays focusable so focus is not dropped to <body>; a second click sends nothing.
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveFocus();
    await user.click(busy);
    expect(posts).toBe(1);
    expect(document.querySelector("[data-join-ring]")).toBeNull();
    release();
    await toast("status", "You're in. See you there.");
    // It goes when its animation ends (e2e/motion.spec.ts).
    expect(document.querySelector("[data-join-ring]")).toHaveAttribute("aria-hidden", "true");
  });

  it("sends `other` and no impression when the page was opened without history state", async () => {
    const user = userEvent.setup();
    backend();
    const sent = rsvpBackend([booked("waitlisted")]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Join activity" }));
    await toast("status", "You're on the waitlist.");
    expect(sent[0]?.body).toEqual({ version: 1, source: "other", impression_id: null });
  });

  it("offers the waitlist when the activity is full", async () => {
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

    expect(await screen.findByText("Full for now · Waitlist available")).toBeInTheDocument();
    expect(screen.getByText("0 spots left · 2 waiting")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Join waitlist" }));
    await toast("status", "You're on the waitlist.");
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
    ["LEVEL_REQUIRED", 422, "Choose your level to join."],
    [
      "LEVEL_NOT_ASKED",
      422,
      "This activity does not ask for a level. Check the page and try again.",
    ],
    ["SOMETHING_NEW", 409, "Something went wrong. Try again."],
  ])("shows %s as its own alert toast, without moving focus", async (code, status, text) => {
    const user = userEvent.setup();
    const calls = backend();
    rsvpBackend([failure(status, code)]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    await user.click(join);
    await toast("alert", text);
    expect(join).toHaveFocus();
    // Never optimistic: the page refetches and shows the server's state.
    await waitFor(() => expect(calls.activity).toBe(2));
  });

  it("keeps the join-specific 404 toast visible when the detail disappears", async () => {
    const user = userEvent.setup();
    backend();
    rsvpBackend([failure(404, "ACTIVITY_NOT_FOUND")]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    server.use(
      http.get("*/api/v1/activities/:reference", () =>
        HttpResponse.json({ error: { code: "ACTIVITY_NOT_FOUND" } }, { status: 404 }),
      ),
    );
    await user.click(join);
    await screen.findByRole("heading", { name: "This activity is not available" });
    await toast("alert", "This activity was cancelled or is no longer open for sign-up.");
  });

  it("never joins again on its own after a lost answer and a cancel elsewhere", async () => {
    // The first join went through but its answer was lost; the viewer then left in another tab
    // and the activity changed, so the kept key no longer matches (VALIDATION_FAILED).
    const user = userEvent.setup();
    const calls = backend();
    const sent = rsvpBackend([lost, failure(422, "VALIDATION_FAILED"), booked("confirmed")]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Join activity" }));
    await toast("alert", "Something went wrong. Try again.");
    await user.click(screen.getByRole("button", { name: "Join activity" }));
    await toast(
      "alert",
      "Your earlier try may have gone through. Check your place on this page before trying again.",
    );
    await waitFor(() => expect(calls.activity).toBe(3));
    expect(sent).toHaveLength(2);
    expect(sent[1]?.key).toBe(sent[0]?.key);

    // Only the viewer's own press joins again, with a new key.
    await user.click(screen.getByRole("button", { name: "Join activity" }));
    await toast("status", "You're in. See you there.");
    expect(sent).toHaveLength(3);
    expect(sent[2]?.key).not.toBe(sent[0]?.key);
  });

  it("a retried join that worked but was cancelled elsewhere says you are not in", async () => {
    // The first join went through but its answer was lost; the viewer then left in another tab.
    // The retry with the same key and level replays the old success: the page reads the RSVP.
    const user = userEvent.setup();
    const calls = backend();
    const asked = ownRsvps(["cancelled"]);
    const sent = rsvpBackend([lost, booked("confirmed")]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    await user.click(join);
    await toast("alert", "Something went wrong. Try again.");
    await user.click(join);
    await toast("alert", "You're not in this activity right now. Join again if you want to.");
    expect(screen.queryByText("You're in. See you there.")).not.toBeInTheDocument();
    expect(sent.map((request) => request.key)).toEqual([sent[0]?.key, sent[0]?.key]);
    await waitFor(() => expect(calls.activity).toBe(3));
    expect(asked.map((url) => url.searchParams.get("activity_id"))).toContain("fixture-activity");
  });

  it("a retried join that worked asks to check the place when the RSVP cannot be read", async () => {
    const user = userEvent.setup();
    backend();
    ownRsvps([], 503);
    rsvpBackend([lost, booked("confirmed")]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    await user.click(join);
    await toast("alert", "Something went wrong. Try again.");
    await user.click(join);
    await toast(
      "alert",
      "Your request went through, but your place could not be checked. Check this page before trying again.",
    );
    expect(screen.queryByText("You're in. See you there.")).not.toBeInTheDocument();
  });

  it("a retried join that was queued and is now offered says so and shows Accept", async () => {
    // The first join queued the viewer but its answer was lost; a spot then opened for them.
    // The retry replays the old waitlist answer: the page says what the server holds now.
    const user = userEvent.setup();
    backend();
    const until = new Date(Date.now() + 2 * 3_600_000).toISOString();
    ownRsvps([{ status: "offered", offer_expires_at: until }]);
    const sent = rsvpBackend([lost, booked("waitlisted")]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    await user.click(join);
    await toast("alert", "Something went wrong. Try again.");
    server.use(
      http.get("*/api/v1/activities/:reference", () =>
        HttpResponse.json({
          asks_level: false,
          ...activity({
            member: true,
            viewer: viewer("offered", ["accept_offer", "decline_offer"], "offered", {
              offer_expires_at: until,
            }),
          }),
        }),
      ),
    );
    await user.click(join);
    await toast("status", "A spot opened for you. Accept it to keep it.");
    expect(screen.queryByText("You're on the waitlist.")).not.toBeInTheDocument();
    expect(screen.queryByText("You're in. See you there.")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Accept spot" })).toBeInTheDocument();
    expect(sent.map((request) => request.key)).toEqual([sent[0]?.key, sent[0]?.key]);
  });

  it("a retried join whose offer has run out, not yet expired by the server, says not in", async () => {
    const user = userEvent.setup();
    backend();
    ownRsvps([
      { status: "offered", offer_expires_at: new Date(Date.now() - 60_000).toISOString() },
    ]);
    rsvpBackend([lost, booked("waitlisted")]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    await user.click(join);
    await toast("alert", "Something went wrong. Try again.");
    await user.click(join);
    await toast("alert", "You're not in this activity right now. Join again if you want to.");
    expect(screen.queryByText(/spot opened/)).not.toBeInTheDocument();
    expect(screen.queryByText("You're on the waitlist.")).not.toBeInTheDocument();
  });

  it("a retried join that is still queued says the waitlist", async () => {
    const user = userEvent.setup();
    backend();
    ownRsvps(["waitlisted"]);
    rsvpBackend([lost, booked("waitlisted")]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    await user.click(join);
    await toast("alert", "Something went wrong. Try again.");
    await user.click(join);
    await toast("status", "You're on the waitlist.");
  });

  it("keeps a new attempt's key until a clear answer, even through more lost answers", async () => {
    const user = userEvent.setup();
    backend();
    ownRsvps(["confirmed"]);
    const sent = rsvpBackend([
      lost,
      failure(422, "VALIDATION_FAILED"),
      lost,
      lost,
      booked("confirmed"),
    ]);
    renderPage();

    const join = await screen.findByRole("button", { name: "Join activity" });
    for (let press = 0; press < 4; press += 1) {
      await user.click(join);
      await waitFor(() => expect(sent).toHaveLength(press + 1));
      await waitFor(() => expect(join).not.toHaveAttribute("aria-disabled"));
    }
    await user.click(join);
    await toast("status", "You're in. See you there.");
    const keys = sent.map((request) => request.key);
    expect(keys).toEqual([keys[0], keys[0], keys[2], keys[2], keys[2]]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("reuses the key to retry an attempt that got no clear answer", async () => {
    const user = userEvent.setup();
    backend();
    ownRsvps(["confirmed"]);
    const sent = rsvpBackend([failure(503, "UNAVAILABLE"), booked("confirmed")]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Join activity" }));
    await toast("alert", "Something went wrong. Try again.");
    await user.click(screen.getByRole("button", { name: "Join activity" }));
    await toast("status", "You're in. See you there.");
    expect(sent.map((request) => request.key)).toEqual([sent[0]?.key, sent[0]?.key]);
  });

  it("asks before leaving; staying returns focus, leaving cancels with the RSVP's version", async () => {
    const user = userEvent.setup();
    backend({ body: activity({ member: true, viewer: viewer("member", ["leave"], "confirmed") }) });
    const sent = rsvpBackend([{ status: 200, body: { ...booked("cancelled").body } }]);
    renderPage();

    const leave = await screen.findByRole("button", { name: "Leave activity" });
    await user.click(leave);
    let dialog = await screen.findByRole("dialog", { name: "Leave this activity?" });
    expect(
      within(dialog).getByText(
        "Your spot will be released and your activity reminders will be cancelled.",
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Stay" }));
    await waitFor(() => expect(leave).toHaveFocus());
    expect(sent).toHaveLength(0);

    await user.click(leave);
    dialog = await screen.findByRole("dialog", { name: "Leave this activity?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave activity" }));
    await toast("status", "Your spot has been released.");
    expect(sent).toEqual([
      { path: "/api/v1/rsvps/fixture-rsvp/cancel", body: { version: 2 }, key: null, csrf: CSRF },
    ]);
  });

  it("leaves the waitlist at once, without a dialog", async () => {
    const user = userEvent.setup();
    backend({
      body: activity({ viewer: viewer("waitlisted", ["leave"], "waitlisted", { position: 1 }) }),
    });
    const sent = rsvpBackend([{ status: 200, body: { ...booked("cancelled").body } }]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Leave waitlist" }));
    await toast("status", "You left the waitlist.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(sent[0]).toMatchObject({ path: "/api/v1/rsvps/fixture-rsvp/cancel" });
  });

  it("accepts an offer with a key, and declines one only after confirming", async () => {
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
    await user.click(screen.getByRole("button", { name: "Accept spot" }));
    await toast("status", "You're in. See you there.");
    expect(sent[0]).toMatchObject({
      path: "/api/v1/rsvps/fixture-rsvp/accept",
      body: { version: 2 },
    });
    expect(sent[0]?.key).toBeTruthy();
    first.unmount();

    renderPage();
    const decline = await screen.findByRole("button", { name: "Decline spot" });
    await user.click(decline);
    let dialog = await screen.findByRole("dialog", { name: "Decline this spot?" });
    expect(
      within(dialog).getByText(
        "The spot goes to the next person on the waitlist. You can't undo this.",
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep the spot" }));
    await waitFor(() => expect(decline).toHaveFocus());
    expect(sent).toHaveLength(1);

    await user.click(decline);
    dialog = await screen.findByRole("dialog", { name: "Decline this spot?" });
    await user.click(within(dialog).getByRole("button", { name: "Decline spot" }));
    await toast("status", "The spot goes to the next person on the waitlist.");
    expect(sent[1]).toMatchObject({ path: "/api/v1/rsvps/fixture-rsvp/cancel", key: null });
  });

  it("a retried accept that worked but was cancelled elsewhere says you are not in", async () => {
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
    ownRsvps(["cancelled"]);
    const sent = rsvpBackend([lost, { status: 200, body: { ...booked("confirmed").body } }]);
    renderPage();

    const accept = await screen.findByRole("button", { name: "Accept spot" });
    await user.click(accept);
    await toast("alert", "Something went wrong. Try again.");
    await user.click(accept);
    await toast("alert", "You're not in this activity right now. Join again if you want to.");
    expect(screen.queryByText("You're in. See you there.")).not.toBeInTheDocument();
    expect(sent.map((request) => request.key)).toEqual([sent[0]?.key, sent[0]?.key]);
  });

  it.each([
    ["waitlisted", null, "You're still on the waitlist."],
    ["offered", 2 * 3_600_000, "A spot is held for you. Accept it to keep it."],
    ["offered", -60_000, "You're not in this activity right now. Join again if you want to."],
  ])(
    "a retried accept counts only a confirmed place: %s says what is held now",
    async (status, expiresIn, text) => {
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
      ownRsvps([
        {
          status,
          offer_expires_at:
            expiresIn === null ? null : new Date(Date.now() + expiresIn).toISOString(),
        },
      ]);
      rsvpBackend([lost, { status: 200, body: { ...booked("confirmed").body } }]);
      renderPage();

      const accept = await screen.findByRole("button", { name: "Accept spot" });
      await user.click(accept);
      await toast("alert", "Something went wrong. Try again.");
      await user.click(accept);
      await toast("alert", text);
      expect(screen.queryByText("You're in. See you there.")).not.toBeInTheDocument();
    },
  );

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

    expect(await screen.findByRole("button", { name: "Accept spot" })).toBeInTheDocument();
    expect(
      await screen.findByText("This offer has ended. Checking your place…", {}, { timeout: 8_000 }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /spot/ })).not.toBeInTheDocument(),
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
    expect(await screen.findByText("Verify your email to join")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Verify your email" })).toHaveAttribute(
      "href",
      "/verify-email",
    );
    expect(screen.queryByRole("button", { name: /Join/ })).not.toBeInTheDocument();
  });

  describe("levels (PR 6)", () => {
    const visitor = (last_level: string | null) => ({
      ...viewer("visitor", ["join"]),
      last_level,
    });
    const member = (level: string | null, status = "confirmed") => {
      const base = viewer(status === "confirmed" ? "member" : "waitlisted", ["leave"], status);
      return { ...base, rsvp: { ...base.rsvp!, level } };
    };
    const dialog = () => screen.findByRole("dialog");

    it("asks the level before joining, pre-filled with the last one, and sends it", async () => {
      const user = userEvent.setup();
      backend({ asksLevel: true, body: activity({ viewer: visitor("beginner") }) });
      const sent = rsvpBackend([booked("confirmed")]);
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Join activity" }));
      const box = await dialog();
      expect(within(box).getByRole("heading", { name: "Your level" })).toBeInTheDocument();
      expect(within(box).getByText("This activity:")).toHaveTextContent(
        "This activity: Intermediate",
      );
      expect(within(box).getByRole("radio", { name: "Beginner" })).toBeChecked();
      // A different level is noted, never blocking.
      expect(
        within(box).getByText(
          "The host set this activity to Intermediate. A different level is fine: you can still take part.",
        ),
      ).toBeInTheDocument();
      expect(sent).toEqual([]);
      await user.click(within(box).getByRole("radio", { name: "Intermediate" }));
      expect(within(box).queryByText(/A different level is fine/)).not.toBeInTheDocument();
      await user.click(within(box).getByRole("button", { name: "Join activity" }));
      await toast("status", "You're in. See you there.");
      expect(sent[0]?.body).toEqual({
        version: 1,
        source: "other",
        impression_id: null,
        level: "intermediate",
      });
    });

    it("asks for a choice when nothing is pre-filled and lets a different level join", async () => {
      const user = userEvent.setup();
      backend({ asksLevel: true, body: activity({ viewer: visitor(null) }) });
      const sent = rsvpBackend([booked("confirmed")]);
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Join activity" }));
      const box = await dialog();
      for (const name of ["Beginner", "Intermediate", "Advanced"]) {
        expect(within(box).getByRole("radio", { name })).not.toBeChecked();
      }
      await user.click(within(box).getByRole("button", { name: "Join activity" }));
      expect(await within(box).findByRole("alert")).toHaveTextContent(
        "Choose your level to continue.",
      );
      expect(sent).toEqual([]);
      await user.click(within(box).getByRole("radio", { name: "Advanced" }));
      expect(within(box).getByText(/A different level is fine/)).toBeInTheDocument();
      await user.click(within(box).getByRole("button", { name: "Join activity" }));
      await toast("status", "You're in. See you there.");
      expect(sent).toHaveLength(1);
      expect(sent[0]?.body).toMatchObject({ level: "advanced" });
    });

    it("asks and saves the level from the detail when the categories request fails", async () => {
      const user = userEvent.setup();
      backend({ asksLevel: true, body: activity({ viewer: visitor("beginner") }) });
      server.use(
        http.get("*/api/v1/categories", () =>
          HttpResponse.json({ error: { code: "UNAVAILABLE" } }, { status: 503 }),
        ),
      );
      const sent = rsvpBackend([booked("confirmed")]);
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Join activity" }));
      const box = await dialog();
      await user.click(within(box).getByRole("radio", { name: "Advanced" }));
      await user.click(within(box).getByRole("button", { name: "Join activity" }));
      await toast("status", "You're in. See you there.");
      expect(sent[0]?.body).toMatchObject({ level: "advanced" });
    });

    it("shows a member their level and a change when the categories request fails", async () => {
      backend({ asksLevel: true, body: activity({ member: true, viewer: member("beginner") }) });
      server.use(
        http.get("*/api/v1/categories", () =>
          HttpResponse.json({ error: { code: "UNAVAILABLE" } }, { status: 503 }),
        ),
      );
      renderPage();
      expect(await screen.findByText("Your level: Beginner")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Change level" })).toBeInTheDocument();
    });

    it("cancelling sends nothing and returns focus to Join", async () => {
      const user = userEvent.setup();
      backend({ asksLevel: true, body: activity({ viewer: visitor("beginner") }) });
      const sent = rsvpBackend([booked("confirmed")]);
      renderPage();

      const join = await screen.findByRole("button", { name: "Join activity" });
      await user.click(join);
      await user.click(within(await dialog()).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(join).toHaveFocus();
      expect(sent).toEqual([]);
    });

    it("asks the level before the waitlist too, with the waitlist button", async () => {
      const user = userEvent.setup();
      backend({
        asksLevel: true,
        body: activity({
          confirmed_count: 8,
          viewer: { ...viewer("visitor", ["join_waitlist"]), last_level: "advanced" },
        }),
      });
      const sent = rsvpBackend([booked("waitlisted")]);
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Join waitlist" }));
      await user.click(within(await dialog()).getByRole("button", { name: "Join waitlist" }));
      await toast("status", "You're on the waitlist.");
      expect(sent[0]?.body).toMatchObject({ level: "advanced" });
    });

    it("shows the place and level a lost join saved, instead of joining again", async () => {
      // The first join (Beginner) went through but its answer was lost. The retry with another
      // level gets IDEMPOTENCY_CONFLICT: the page reads the real place and offers Change level.
      const user = userEvent.setup();
      const calls = backend({ asksLevel: true, body: activity({ viewer: visitor("beginner") }) });
      const sent = rsvpBackend([lost, failure(409, "IDEMPOTENCY_CONFLICT"), booked("confirmed")]);
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Join activity" }));
      await user.click(within(await dialog()).getByRole("button", { name: "Join activity" }));
      await toast("alert", "Something went wrong. Try again.");
      await waitFor(() => expect(calls.activity).toBe(2));

      const later = backend({
        asksLevel: true,
        body: activity({ member: true, viewer: member("beginner") }),
      });
      await user.click(screen.getByRole("button", { name: "Join activity" }));
      const box = await dialog();
      await user.click(within(box).getByRole("radio", { name: "Advanced" }));
      await user.click(within(box).getByRole("button", { name: "Join activity" }));
      await toast(
        "alert",
        "Your earlier try may have gone through. Check your place on this page before trying again.",
      );
      expect(await screen.findByText("Your level: Beginner")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Change level" })).toBeInTheDocument();
      expect(later.activity).toBeGreaterThan(0);
      expect(sent).toHaveLength(2);
      expect(sent[1]?.key).toBe(sent[0]?.key);
      expect(sent[1]?.body).toMatchObject({ level: "advanced" });
    });

    /**
     * The page opened from an invitation: the preview (`POST …/invites/redeem`) answers as a
     * visitor, or with what `over` says at that moment, and every preview request is counted.
     */
    function invitation(over: () => Overrides = () => ({})) {
      stashInvite("Ab3dE5gH7j", "fixture-invite-token");
      const redeems: unknown[] = [];
      server.use(
        http.post("*/api/v1/activities/:id/invites/redeem", async ({ request }) => {
          redeems.push(await request.json());
          return HttpResponse.json({
            asks_level: true,
            ...activity({ visibility: "invite_only", viewer: visitor("beginner"), ...over() }),
          });
        }),
      );
      return redeems;
    }
    const preview = () => screen.queryByText("Invitation preview");

    /** Join at Beginner (its answer lost), then press Join again at Advanced. */
    async function joinTwice(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole("button", { name: "Join activity" }));
      await user.click(within(await dialog()).getByRole("button", { name: "Join activity" }));
      await toast("alert", "Something went wrong. Try again.");
      await user.click(screen.getByRole("button", { name: "Join activity" }));
      const box = await dialog();
      await user.click(within(box).getByRole("radio", { name: "Advanced" }));
      await user.click(within(box).getByRole("button", { name: "Join activity" }));
    }

    it("leaves an invitation for the detail once a lost join is found: its level, no Join", async () => {
      // From an invitation, the first join (Beginner) went through but its answer was lost. The
      // retry at Advanced reuses the key and gets IDEMPOTENCY_CONFLICT: the viewer holds a place,
      // so the page ends the preview and shows the detail's real place and level.
      const user = userEvent.setup();
      invitation();
      const calls = backend({
        asksLevel: true,
        body: activity({ visibility: "invite_only", member: true, viewer: member("beginner") }),
      });
      ownRsvps([{ status: "confirmed", level: "beginner" }]);
      const sent = rsvpBackend([lost, failure(409, "IDEMPOTENCY_CONFLICT")]);
      renderPage();

      expect(await screen.findByText("Invitation preview")).toBeInTheDocument();
      await joinTwice(user);
      await toast(
        "alert",
        "Your earlier try may have gone through. Check your place on this page before trying again.",
      );
      expect(await screen.findByText("Your level: Beginner")).toBeInTheDocument();
      expect(preview()).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Join activity" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Change level" })).toBeInTheDocument();
      expect(calls.activity).toBeGreaterThan(0);
      expect(sessionStorage.getItem("gatherx.pending-invite")).toBeNull();
      expect(sent).toHaveLength(2);
      expect(sent[1]?.key).toBe(sent[0]?.key);
      expect(sent[1]?.body).toMatchObject({
        level: "advanced",
        invite_token: "fixture-invite-token",
      });
    });

    // ADR 0031: the photo of an invite-only activity is only for those who can open its page.
    const photo = { cover_url: "/media/cover/court.webp" };
    const cover = () => screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement;
    const image = () => cover().querySelector("img");
    /** The drawing arrives a moment after the page. */
    const drawn = () =>
      waitFor(() => expect(cover().querySelector("[data-placeholder] path")).toBeInTheDocument());

    it("shows the drawing on an invitation, and the photo from the join on", async () => {
      const user = userEvent.setup();
      invitation(() => photo);
      backend({
        asksLevel: true,
        body: activity({
          ...photo,
          visibility: "invite_only",
          member: true,
          viewer: member("beginner"),
        }),
      });
      rsvpBackend([booked("confirmed")]);
      renderPage();
      expect(await screen.findByText("Invitation preview")).toBeInTheDocument();
      // Not even asked for: the server would refuse it.
      expect(image()).toBeNull();
      await drawn();
      await user.click(screen.getByRole("button", { name: "Join activity" }));
      await user.click(within(await dialog()).getByRole("button", { name: "Join activity" }));
      expect(await screen.findByText("Your level: Beginner")).toBeInTheDocument();
      expect(image()).toHaveAttribute("src", photo.cover_url);
    });

    it("shows the photo on an invitation once the host has opened the activity to everyone", async () => {
      invitation(() => ({ ...photo, visibility: "public" }));
      backend();
      renderPage();
      expect(await screen.findByText("Invitation preview")).toBeInTheDocument();
      expect(image()).toHaveAttribute("src", photo.cover_url);
    });

    it("goes back to the drawing when a member leaves with the invitation still open", async () => {
      const user = userEvent.setup();
      let viewer: Record<string, unknown> = member("beginner");
      invitation(() => ({ ...photo, viewer }));
      backend();
      rsvpBackend([{ status: 200, body: booked("cancelled").body }]);
      renderPage();
      const leave = await screen.findByRole("button", { name: "Leave activity" });
      expect(preview()).toBeInTheDocument();
      expect(image()).toHaveAttribute("src", photo.cover_url);
      fireEvent.load(image() as Element);

      await user.click(leave);
      viewer = visitor("beginner");
      await user.click(within(await dialog()).getByRole("button", { name: "Leave activity" }));
      expect(await screen.findByRole("button", { name: "Join activity" })).toBeInTheDocument();
      expect(preview()).toBeInTheDocument();
      expect(image()).toBeNull();
      await drawn();
    });

    it("says that the activity is not available, with no picture, after a member has left it", async () => {
      const user = userEvent.setup();
      backend({
        body: activity({
          ...photo,
          visibility: "invite_only",
          member: true,
          viewer: member("beginner"),
        }),
      });
      rsvpBackend([{ status: 200, body: booked("cancelled").body }]);
      renderPage();
      const leave = await screen.findByRole("button", { name: "Leave activity" });
      expect(image()).toHaveAttribute("src", photo.cover_url);
      await user.click(leave);
      const question = await dialog();
      backend({ status: 404, body: { error: { code: "ACTIVITY_NOT_FOUND", message: "x" } } });
      await user.click(within(question).getByRole("button", { name: "Leave activity" }));
      expect(
        await screen.findByRole("heading", { name: "This activity is not available" }),
      ).toBeInTheDocument();
      expect(document.querySelector("img")).toBeNull();
    });

    it.each([
      ["the preview is unavailable", 503, "UNAVAILABLE"],
      ["the invitation was revoked", 422, "INVITE_REVOKED"],
    ])(
      "shows the detail and the place after a join from an invitation, when %s and lists are slow",
      async (_, status, code) => {
        // The join answers confirmed. Reading the preview again then fails, and another list the
        // join refreshes is slow: the page must still leave the preview for the real detail.
        const user = userEvent.setup();
        stashInvite("Ab3dE5gH7j", "fixture-invite-token");
        const redeems: unknown[] = [];
        server.use(
          http.post("*/api/v1/activities/:id/invites/redeem", async ({ request }) => {
            redeems.push(await request.json());
            return redeems.length === 1
              ? HttpResponse.json({
                  asks_level: true,
                  ...activity({ visibility: "invite_only", viewer: visitor("beginner") }),
                })
              : HttpResponse.json({ error: { code, message: code } }, { status });
          }),
        );
        const calls = backend({
          asksLevel: true,
          body: activity({ visibility: "invite_only", member: true, viewer: member("beginner") }),
        });
        const sent = rsvpBackend([booked("confirmed")]);
        let release = () => {};
        const slow = new Promise<void>((resolve) => (release = resolve));
        const { client } = renderPage();
        // An upcoming list elsewhere in the app, refreshed by the join, answers only at the end.
        const upcoming = new QueryObserver(client, {
          queryKey: privateKey(VIEWER, "rsvps", "upcoming", 3),
          queryFn: async () => {
            await slow;
            return [];
          },
          initialData: [],
          staleTime: Infinity,
        });
        const stop = upcoming.subscribe(() => {});
        try {
          expect(await screen.findByText("Invitation preview")).toBeInTheDocument();
          await user.click(await screen.findByRole("button", { name: "Join activity" }));
          await user.click(within(await dialog()).getByRole("button", { name: "Join activity" }));

          expect(await screen.findByText("Your level: Beginner")).toBeInTheDocument();
          expect(screen.getByText("You're in.")).toBeInTheDocument();
          await toast("status", "You're in. See you there.");
          expect(preview()).not.toBeInTheDocument();
          expect(screen.queryByRole("alert")).not.toBeInTheDocument();
          expect(screen.queryByRole("button", { name: "Join activity" })).not.toBeInTheDocument();
          expect(calls.activity).toBeGreaterThan(0);
          expect(sessionStorage.getItem("gatherx.pending-invite")).toBeNull();
          expect(sent).toHaveLength(1);
          // Said once: not again when the slow list is done.
          release();
          await waitFor(() => expect(upcoming.getCurrentResult().isFetching).toBe(false));
          expect(screen.getAllByText("You're in. See you there.")).toHaveLength(1);
        } finally {
          release();
          stop();
        }
      },
    );

    it.each([
      ["succeeds", () => booked("confirmed")],
      ["is refused and finds an earlier place", () => failure(409, "IDEMPOTENCY_CONFLICT")],
    ])(
      "says nothing on another activity and keeps its invitation when the first join %s",
      async (_, answer) => {
        // From the invitation to A, the join is still waiting when the viewer opens the invitation
        // to B. A's late answer belongs to A: no message on B's page, and B's invitation stays.
        const user = userEvent.setup();
        const B = "Zz9yX8wV7u";
        stashInvite("Ab3dE5gH7j", "fixture-invite-token");
        server.use(
          http.post("*/api/v1/activities/:id/invites/redeem", ({ params }) =>
            HttpResponse.json({
              asks_level: true,
              ...activity({
                visibility: "invite_only",
                viewer: visitor("beginner"),
                ...(params.id === B && {
                  id: "fixture-activity-b",
                  public_slug: B,
                  title: "Board game evening",
                }),
              }),
            }),
          ),
        );
        backend({ asksLevel: true });
        ownRsvps([{ status: "confirmed", level: "beginner" }]);
        let release = () => {};
        const waiting = new Promise<void>((resolve) => (release = resolve));
        const joins: string[] = [];
        server.use(
          http.post("*/api/v1/activities/:id/rsvps", async ({ params }) => {
            joins.push(String(params.id));
            await waiting;
            const { status, body } = answer();
            return HttpResponse.json(body, { status });
          }),
        );
        const { client, router } = renderPage();
        try {
          await user.click(await screen.findByRole("button", { name: "Join activity" }));
          await user.click(within(await dialog()).getByRole("button", { name: "Join activity" }));
          await waitFor(() => expect(joins).toEqual(["fixture-activity"]));

          stashInvite(B, "fixture-invite-token-b");
          await act(() => router.navigate(`/a/${B}`));
          expect(
            await screen.findByRole("heading", { level: 1, name: "Board game evening" }),
          ).toBeInTheDocument();
          expect(preview()).toBeInTheDocument();

          release();
          await waitFor(() => expect(client.isMutating()).toBe(0));
          await waitFor(() => expect(client.isFetching()).toBe(0));
          expect(document.querySelector('[role="status"] p, [role="alert"] p')).toBeNull();
          expect(
            JSON.parse(sessionStorage.getItem("gatherx.pending-invite") ?? "null"),
          ).toMatchObject({ slug: B, token: "fixture-invite-token-b" });
          expect(preview()).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Join activity" })).toBeInTheDocument();
        } finally {
          release();
        }
      },
    );

    it("keeps an invitation and reads its preview again when the conflict left no place", async () => {
      const user = userEvent.setup();
      const redeems = invitation();
      const calls = backend({ asksLevel: true });
      ownRsvps(["cancelled"]);
      rsvpBackend([lost, failure(409, "IDEMPOTENCY_CONFLICT")]);
      renderPage();

      expect(await screen.findByText("Invitation preview")).toBeInTheDocument();
      await joinTwice(user);
      await toast(
        "alert",
        "Your earlier try may have gone through. Check your place on this page before trying again.",
      );
      await waitFor(() => expect(redeems.length).toBeGreaterThanOrEqual(3));
      expect(preview()).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Join activity" })).toBeInTheDocument();
      expect(calls.activity).toBe(0);
      expect(sessionStorage.getItem("gatherx.pending-invite")).not.toBeNull();
    });

    it("keeps an invitation and asks to check when the place cannot be read", async () => {
      const user = userEvent.setup();
      invitation();
      const calls = backend({ asksLevel: true });
      const asked = ownRsvps([], 503);
      rsvpBackend([lost, failure(409, "IDEMPOTENCY_CONFLICT")]);
      renderPage();

      expect(await screen.findByText("Invitation preview")).toBeInTheDocument();
      await joinTwice(user);
      // The conflict's own message already says to check before trying again.
      await toast(
        "alert",
        "Your earlier try may have gone through. Check your place on this page before trying again.",
      );
      expect(asked.length).toBeGreaterThan(0);
      expect(preview()).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Join activity" })).toBeInTheDocument();
      expect(calls.activity).toBe(0);
    });

    it("shows a member their level and saves a change", async () => {
      const user = userEvent.setup();
      const calls = backend({
        asksLevel: true,
        body: activity({ member: true, viewer: member("beginner") }),
      });
      const sent = rsvpBackend([{ status: 200, body: { ...booked("confirmed").body } }]);
      renderPage();

      expect(await screen.findByText("Your level: Beginner")).toBeInTheDocument();
      const change = screen.getByRole("button", { name: "Change level" });
      await user.click(change);
      const box = await dialog();
      expect(within(box).getByRole("heading", { name: "Change your level" })).toBeInTheDocument();
      expect(within(box).getByRole("radio", { name: "Beginner" })).toBeChecked();
      await user.click(within(box).getByRole("radio", { name: "Advanced" }));
      await user.click(within(box).getByRole("button", { name: "Save level" }));
      await toast("status", "Your level is saved.");
      expect(sent).toEqual([
        {
          path: "/api/v1/rsvps/fixture-rsvp/level",
          body: { level: "advanced" },
          key: null,
          csrf: CSRF,
        },
      ]);
      await waitFor(() => expect(calls.activity).toBe(2));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(change).toHaveFocus();
    });

    it("shows a failed level change as an alert and keeps the dialog", async () => {
      const user = userEvent.setup();
      backend({ asksLevel: true, body: activity({ member: true, viewer: member("beginner") }) });
      rsvpBackend([failure(409, "RSVP_INVALID_TRANSITION")]);
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Change level" }));
      const box = await dialog();
      await user.click(within(box).getByRole("button", { name: "Save level" }));
      await screen.findByText(/./, { selector: '[role="alert"] p' });
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("reads Not set for an RSVP from before levels, also on the waitlist", async () => {
      backend({
        asksLevel: true,
        body: activity({ viewer: member(null, "waitlisted") }),
      });
      renderPage();
      expect(await screen.findByText("Your level: Not set")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Change level" })).toBeInTheDocument();
    });

    it("shows no level and no change once the activity has started", async () => {
      backend({
        asksLevel: true,
        body: activity({
          member: true,
          starts_at: "2000-01-01T12:00:00Z",
          ends_at: "2099-12-19T14:00:00Z",
          viewer: member("beginner"),
        }),
      });
      renderPage();
      expect(await screen.findByText("Your level: Beginner")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Change level" })).not.toBeInTheDocument();
    });

    it("asks nothing where the category does not ask, and shows no level line", async () => {
      backend({ body: activity({ member: true, viewer: member("beginner") }) });
      renderPage();
      expect(await screen.findByRole("button", { name: /Leave/ })).toBeInTheDocument();
      expect(screen.queryByText(/Your level/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Change level" })).not.toBeInTheDocument();
    });
  });

  it("shows the bar in Chinese and Malay", async () => {
    initI18n("zh-CN");
    backend();
    const chinese = renderPage();
    expect(await screen.findByRole("button", { name: "加入活动" })).toBeInTheDocument();
    expect(screen.getByText("RM 12 / 人")).toBeInTheDocument();
    chinese.unmount();

    initI18n("ms");
    backend();
    renderPage();
    expect(await screen.findByRole("button", { name: "Sertai aktiviti" })).toBeInTheDocument();
    expect(screen.getByText("RM 12 / orang")).toBeInTheDocument();
  });
});

describe("ActivityRoute offer link (T-W5.01)", () => {
  const OFFER = "?offer=1";
  const open = () =>
    activity({
      member: true,
      viewer: viewer("offered", ["accept_offer", "decline_offer"], "offered", {
        offer_expires_at: "2099-12-18T10:30:00Z",
      }),
    });
  const card = () => screen.queryByRole("region", { name: "A spot is being held for you" });
  const generic = () => screen.queryByRole("region", { name: "About this link" });

  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    initI18n("en");
  });

  it("shows the account that holds the offer a card, and opening the page accepts nothing", async () => {
    backend({ body: open() });
    const sent = rsvpBackend([{ status: 200, body: booked("confirmed").body }]);
    renderPage("Ab3dE5gH7j", undefined, OFFER);

    const found = await screen.findByRole("region", { name: "A spot is being held for you" });
    expect(
      within(found).getByText(
        "Reserved until 18 Dec 2099, 18:30. Nothing happens until you press the button.",
      ),
    ).toBeInTheDocument();
    expect(within(found).getByRole("button", { name: "Accept spot" })).toBeEnabled();
    expect(generic()).not.toBeInTheDocument();
    // Time passes and the page settles; still nothing was sent.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sent).toHaveLength(0);
  });

  it("accepts through the existing endpoint only when the button is pressed, once", async () => {
    const user = userEvent.setup();
    backend({ body: open() });
    const sent = rsvpBackend([{ status: 200, body: booked("confirmed").body }]);
    renderPage("Ab3dE5gH7j", undefined, OFFER);

    const found = await screen.findByRole("region", { name: "A spot is being held for you" });
    await user.click(within(found).getByRole("button", { name: "Accept spot" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      path: "/api/v1/rsvps/fixture-rsvp/accept",
      body: { version: 2 },
    });
    expect(sent[0]?.key).toBeTruthy();
    expect(sent[0]?.csrf).toBe(CSRF);
    // The card keeps saying it worked after the page refetches.
    expect(
      await screen.findAllByText("You're in. See you there.", { selector: "p" }),
    ).not.toHaveLength(0);
    expect(card()).not.toBeInTheDocument();
  });

  it("shows a failed accept as an error and keeps the button", async () => {
    const user = userEvent.setup();
    backend({ body: open() });
    rsvpBackend([failure(409, "OFFER_EXPIRED")]);
    renderPage("Ab3dE5gH7j", undefined, OFFER);

    const found = await screen.findByRole("region", { name: "A spot is being held for you" });
    await user.click(within(found).getByRole("button", { name: "Accept spot" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("gives every other case the same notice and no accept button of its own", async () => {
    const cases = [
      activity({ member: true, viewer: viewer("member", ["leave"], "confirmed") }),
      activity({ viewer: viewer("visitor", ["join"]) }),
      activity({ viewer: viewer("waitlisted", ["leave"], "waitlisted", { position: 2 }) }),
      activity({ viewer: viewer("host", ["manage"]) }),
      // An offer that is open but on an activity that was cancelled: nothing to accept.
      activity({
        status: "cancelled",
        viewer: viewer("offered", ["accept_offer"], "offered", {
          offer_expires_at: "2099-12-18T10:30:00Z",
        }),
      }),
    ];
    const texts: (string | null | undefined)[] = [];
    for (const body of cases) {
      backend({ body });
      const view = renderPage("Ab3dE5gH7j", undefined, OFFER);
      const notice = await screen.findByRole("region", { name: "About this link" });
      texts.push(notice.textContent);
      expect(card()).not.toBeInTheDocument();
      expect(within(notice).queryByRole("button")).not.toBeInTheDocument();
      view.unmount();
    }
    // The text is the same for all of them, so a forwarded link says nothing about the account.
    expect(new Set(texts).size).toBe(1);
    expect(texts[0]).not.toMatch(/waitlist|confirmed|host|cancel/i);
  });

  it("shows nothing extra without ?offer=1", async () => {
    backend({ body: open() });
    renderPage();
    expect(await screen.findByText("A spot is yours to claim")).toBeInTheDocument();
    expect(card()).not.toBeInTheDocument();
    expect(generic()).not.toBeInTheDocument();
  });

  it("leaves Accept out of the bar while the card shows it, and keeps Decline (T-W5.02)", async () => {
    backend({ body: open() });
    const withCard = renderPage("Ab3dE5gH7j", undefined, OFFER);
    await screen.findByRole("region", { name: "A spot is being held for you" });
    const bar = screen.getByRole("region", { name: "Your place" });
    expect(within(bar).queryByRole("button", { name: "Accept spot" })).not.toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Decline spot" })).toBeInTheDocument();
    // One Accept on the page: the card's.
    expect(screen.getAllByRole("button", { name: "Accept spot" })).toHaveLength(1);
    withCard.unmount();

    backend({ body: open() });
    renderPage();
    const plain = await screen.findByRole("region", { name: "Your place" });
    expect(within(plain).getByRole("button", { name: "Accept spot" })).toBeInTheDocument();
  });

  it("reads in Chinese and Malay", async () => {
    initI18n("zh-CN");
    backend({ body: open() });
    const chinese = renderPage("Ab3dE5gH7j", undefined, OFFER);
    expect(await screen.findByRole("region", { name: "有一个名额为你保留" })).toBeInTheDocument();
    chinese.unmount();

    initI18n("ms");
    backend({ body: open() });
    renderPage("Ab3dE5gH7j", undefined, OFFER);
    expect(
      await screen.findByRole("region", { name: "Satu tempat disimpan untuk anda" }),
    ).toBeInTheDocument();
  });
});
