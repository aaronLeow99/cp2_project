import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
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

function rsvp(status: string, offer_expires_at: string | null = null) {
  return {
    id: "fixture-rsvp",
    activity_id: "fixture-activity",
    status,
    version: 1,
    queued_at: "2099-12-01T00:00:00Z",
    offer_expires_at,
    activity_title: "Doubles night, intermediate",
    activity_starts_at: "2099-12-19T12:00:00Z",
  };
}

function backend({
  body = activity() as unknown,
  status = 200,
  mine = null as ReturnType<typeof rsvp> | null,
} = {}) {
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
      return HttpResponse.json({ items: mine ? [mine] : [], next_cursor: null });
    }),
  );
  return calls;
}

function renderPage(slug = "Ab3dE5gH7j") {
  const router = createMemoryRouter(
    [
      { path: "/a/:slug", element: <ActivityRoute /> },
      { path: "/", element: <h1>For You page</h1> },
    ],
    { initialEntries: [`/a/${slug}`] },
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
    // A visitor with seats left: nothing where the Join button will go (T-W3.02).
    expect(place()).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(calls.rsvpQueries[0]?.searchParams.get("activity_id")).toBe("fixture-activity");
  });

  it("shows a confirmed member the address and a Maps link that opens in a new tab", async () => {
    backend({ body: activity({ member: true }), mine: rsvp("confirmed") });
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
    backend({ body: activity({ member: true, organiser_id: VIEWER }) });
    renderPage();
    expect(
      await within(await screen.findByRole("region", { name: "Your place" })).findByText(
        "You are hosting",
      ),
    ).toBeInTheDocument();
  });

  it("shows an offered place with its deadline and a waitlisted place", async () => {
    backend({ body: activity({ member: true }), mine: rsvp("offered", "2099-12-18T10:30:00Z") });
    const first = renderPage();
    expect(
      await screen.findByText("A place is held for you until 18 Dec 2099, 18:30"),
    ).toBeInTheDocument();
    first.unmount();

    backend({ mine: rsvp("waitlisted") });
    renderPage();
    expect(await screen.findByText("You're on the waitlist")).toBeInTheDocument();
    expect(screen.queryByText(ADDRESS)).not.toBeInTheDocument();
  });

  it("marks a full activity and its full waitlist", async () => {
    backend({ body: activity({ confirmed_count: 8, waitlist_count: 4 }) });
    renderPage();
    expect(await screen.findByText("Full for now")).toBeInTheDocument();
    expect(screen.getByText("Full")).toBeInTheDocument();
    expect(screen.getByText("No spots left")).toBeInTheDocument();
    expect(screen.getByText("Waitlist full")).toBeInTheDocument();
    expect(screen.queryByText(/more to go ahead/)).not.toBeInTheDocument();
  });

  it("shows a cancelled activity to a former participant", async () => {
    backend({
      body: activity({ status: "cancelled", cancelled_at: "2099-12-10T00:00:00Z" }),
      mine: rsvp("withdrawn"),
    });
    renderPage();
    expect(await screen.findByText("This activity was cancelled")).toBeInTheDocument();
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
  });

  it("says the activity has ended once its end time has passed", async () => {
    backend({
      body: activity({ starts_at: "2020-01-04T12:00:00Z", ends_at: "2020-01-04T14:00:00Z" }),
      mine: rsvp("confirmed"),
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
