import { defaultScheduler, notifyManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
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
import { ForYouRoute } from "./ForYouRoute";

const COUNTRY = "fixture-country";
const SELANGOR = "fixture-selangor";
const PJ = "fixture-pj";
const profile = {
  id: "fixture-user",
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
  { id: COUNTRY, parent_id: null, level: "country", code: "my", name: "Malaysia", sort_order: 0 },
  {
    id: SELANGOR,
    parent_id: COUNTRY,
    level: "state",
    code: "sgr",
    name: "Selangor",
    sort_order: 1,
  },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
];
const category = (code: string, index: number) => ({
  id: `cat-${code}`,
  code,
  name: code,
  icon: "goal",
  cover_color_key: "orange",
  is_pilot: true,
  is_outdoor: false,
  is_team_based: false,
  sort_order: index,
});
const categories = [category("futsal", 0), category("badminton", 1)];

let serial = 0;
function activity(title: string, categoryId = "cat-futsal") {
  serial += 1;
  return {
    id: `fixture-activity-${serial}`,
    public_slug: `slug-${serial}`,
    title,
    description: "",
    category_id: categoryId,
    organiser_id: "fixture-host",
    organiser_name: "Mei Ling",
    visibility: "public",
    payment_note: null,
    status: "published",
    starts_at: "2026-12-12T12:00:00Z",
    ends_at: "2026-12-12T14:00:00Z",
    min_players: 4,
    max_players: 10,
    skill_min: 1,
    skill_max: 5,
    fee_minor_units: 0,
    currency: "MYR",
    waitlist_capacity: 5,
    confirmed_count: 3,
    waitlist_count: 0,
    cancelled_at: null,
    version: 1,
    venue: {
      id: "fixture-venue",
      name: "Kelana Jaya futsal court",
      address: null,
      area_id: PJ,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: "area",
      maps_url: null,
    },
  };
}
type Item = ReturnType<typeof activity> | Record<string, string | number | null>;
const page = (items: Item[], next: string | null = null) => ({ items, next_cursor: next });

interface Backend {
  picks?: Item[] | "error";
  feed?: (url: URL) => ReturnType<typeof page>;
  rsvps?: Item[];
}

function backend({ picks = [], feed, rsvps = [] }: Backend = {}) {
  const calls = {
    recommendations: 0,
    activities: [] as URL[],
    events: [] as {
      csrf: string | null;
      body: { events: { impression_id: string; type: string }[] };
    }[],
  };
  server.use(
    http.get("*/api/v1/users/me", () => HttpResponse.json(profile)),
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: categories })),
    http.get("*/api/v1/users/me/category-prefs", () =>
      HttpResponse.json({ category_ids: ["cat-badminton"], is_default: true }),
    ),
    http.get("*/api/v1/users/me/rsvps", () => HttpResponse.json(page(rsvps))),
    http.get("*/api/v1/recommendations", () => {
      calls.recommendations += 1;
      if (picks === "error")
        return HttpResponse.json({ error: { code: "X", message: "x" } }, { status: 503 });
      return HttpResponse.json({
        recommendation_id: "fixture-request",
        items: picks.map((item, index) => ({
          impression_id: `fixture-impression-${index}`,
          position: index + 1,
          activity: item,
        })),
      });
    }),
    http.post("*/api/v1/recommendations/events", async ({ request }) => {
      calls.events.push({
        csrf: request.headers.get("X-CSRF-Token"),
        body: (await request.json()) as { events: { impression_id: string; type: string }[] },
      });
      return new HttpResponse(null, { status: 204 });
    }),
    http.get("*/api/v1/activities", ({ request }) => {
      const url = new URL(request.url);
      calls.activities.push(url);
      return HttpResponse.json(feed ? feed(url) : page([]));
    }),
  );
  return calls;
}

/** Renders / with the session already loaded, as the route guards leave it. */
function renderPage(path = "/") {
  const router = createMemoryRouter(
    [
      { path: "/", element: <ForYouRoute /> },
      { path: "/search", element: <p>Search page</p> },
    ],
    { initialEntries: [path] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, profile);
  return { ...renderWithProviders(<RouterProvider router={router} />, client), router };
}

describe("ForYouRoute", () => {
  afterEach(() => {
    initI18n("en");
  });

  it("shows picks, a section per pinned category and the next games", async () => {
    backend({
      picks: [activity("Friday night futsal")],
      feed: (url) =>
        url.searchParams.get("category_id") === "cat-badminton"
          ? page([activity("Doubles night", "cat-badminton")])
          : page([]),
      rsvps: [
        {
          id: "fixture-rsvp",
          activity_id: "fixture-joined",
          activity_title: "Sunday board games",
          activity_starts_at: "2026-12-13T06:00:00Z",
          status: "waitlisted",
          queued_at: "2026-12-10T06:00:00Z",
          offer_expires_at: null,
          version: 1,
        },
      ],
    });
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "For You" })).toBeInTheDocument();
    expect(await screen.findByText("Selangor · Petaling Jaya")).toBeInTheDocument();

    const picked = screen.getByRole("region", { name: "Picked for you" });
    expect(
      await within(picked).findByRole("link", { name: /Friday night futsal/ }),
    ).toHaveAttribute("href", expect.stringMatching(/^\/a\/slug-\d+$/));
    const badminton = await screen.findByRole("region", { name: "Badminton" });
    expect(await within(badminton).findByRole("link", { name: /Doubles night/ })).toBeVisible();
    // "See all" opens Explore on that category; the picks have no "See all".
    expect(within(badminton).getByRole("link", { name: "See all Badminton" })).toHaveAttribute(
      "href",
      "/explore?cat=badminton",
    );
    expect(within(picked).queryByRole("link", { name: /See all/ })).not.toBeInTheDocument();

    const next = await screen.findByRole("link", { name: /Sunday board games/ });
    expect(next).toHaveAttribute("href", "/a/fixture-joined");
    expect(next).toHaveTextContent("Waitlist");
    expect(screen.getByRole("heading", { name: "Short a player?" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create activity" })).toHaveAttribute(
      "href",
      "/create",
    );
  });

  it("records a click on a picked card, with the CSRF header", async () => {
    document.cookie = "__Host-gatherx-csrf=test-csrf; Path=/; Secure";
    const calls = backend({ picks: [activity("Friday night futsal")] });
    renderPage();
    const card = await screen.findByRole("link", { name: /Friday night futsal/ });
    // Stay on /: this test router has no /a/:slug route.
    card.addEventListener("click", (event) => event.preventDefault());
    await userEvent.setup().click(card);
    await waitFor(() => expect(calls.events).toHaveLength(1));
    expect(calls.events[0]).toEqual({
      csrf: "test-csrf",
      body: {
        events: [expect.objectContaining({ impression_id: "fixture-impression-0", type: "click" })],
      },
    });
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it("sends the section and feed filters with the home area", async () => {
    const calls = backend();
    renderPage();
    await screen.findByText("Nothing scheduled yet.");
    const section = calls.activities.find((url) => url.searchParams.has("category_id"));
    expect(Object.fromEntries(section?.searchParams ?? [])).toEqual({
      category_id: "cat-badminton",
      area_id: PJ,
      limit: "4",
    });
  });

  it("offers the Nearby tab when nothing is picked", async () => {
    backend();
    const { router } = renderPage();
    expect(
      await screen.findByText(
        "Nothing in your pinned activities near Selangor · Petaling Jaya yet.",
      ),
    ).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "See what's on nearby" }));
    expect(screen.getByRole("tab", { name: "Nearby" })).toHaveAttribute("aria-selected", "true");
    expect(router.state.location.search).toBe("?tab=nearby");
  });

  it("shows an error with Retry when picks fail", async () => {
    const calls = backend({ picks: "error" });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your picks.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(calls.recommendations).toBe(2));
  });

  it.each([500, 503, "malformed"] as const)(
    "keeps category cards, upcoming games and feeds usable when picks fail (%s)",
    async (failure) => {
      backend({
        feed: (url) =>
          url.searchParams.has("category_id")
            ? page([activity("Pinned doubles", "cat-badminton")])
            : page([activity("Browse session", "cat-badminton")]),
        rsvps: [
          {
            id: "fixture-rsvp",
            activity_id: "fixture-joined",
            activity_title: "Upcoming board games",
            activity_starts_at: "2026-12-13T06:00:00Z",
            status: "waitlisted",
          },
        ],
      });
      let fail = true;
      server.use(
        http.get("*/api/v1/recommendations", () => {
          if (fail && failure === "malformed")
            return HttpResponse.json({ recommendation_id: "fixture", items: null });
          if (fail && typeof failure === "number")
            return HttpResponse.json({ error: { code: "X", message: "x" } }, { status: failure });
          return HttpResponse.json({
            recommendation_id: "fixture",
            items: [{ impression_id: null, position: 1, activity: activity("Recovered pick") }],
          });
        }),
      );
      const expectedReactError =
        failure === "malformed"
          ? vi.spyOn(console, "error").mockImplementation(() => {})
          : undefined;
      try {
        renderPage();
        const picks = screen.getByRole("region", { name: "Picked for you" });
        expect(await within(picks).findByRole("alert")).toHaveTextContent(
          "Could not load your picks.",
        );
        expect(await screen.findByRole("link", { name: /Pinned doubles/ })).toBeVisible();
        expect(await screen.findByRole("link", { name: /Upcoming board games/ })).toBeVisible();
        const user = userEvent.setup();
        for (const name of ["Nearby", "This weekend", "Free only"]) {
          await user.click(screen.getByRole("tab", { name }));
          expect(await screen.findByRole("link", { name: /Browse session/ })).toBeVisible();
        }
        await user.click(screen.getByRole("tab", { name: "For You" }));
        await within(screen.getByRole("region", { name: "Picked for you" })).findByRole("alert");
        if (failure === "malformed") {
          // Resolving refetch and notifying its React observer are separate steps.
          notifyManager.setScheduler((notify) => {
            setTimeout(notify, 50);
          });
        }
        fail = false;
        await user.click(screen.getByRole("button", { name: "Retry" }));
        expect(await screen.findByRole("link", { name: /Recovered pick/ })).toBeVisible();
      } finally {
        if (failure === "malformed") notifyManager.setScheduler(defaultScheduler);
        expectedReactError?.mockRestore();
      }
    },
  );

  it("serves cards with null impression IDs without sending a click event", async () => {
    document.cookie = "__Host-gatherx-csrf=test-csrf; Path=/; Secure";
    const calls = backend();
    server.use(
      http.get("*/api/v1/recommendations", () =>
        HttpResponse.json({
          recommendation_id: "no-consent",
          items: [{ impression_id: null, position: 1, activity: activity("Untracked session") }],
        }),
      ),
    );
    try {
      renderPage();
      const card = await screen.findByRole("link", { name: /Untracked session/ });
      card.addEventListener("click", (event) => event.preventDefault());
      await userEvent.setup().click(card);
      expect(calls.events).toEqual([]);
    } finally {
      document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    }
  });

  it("does not ask for new picks when the window regains focus", async () => {
    const calls = backend({ picks: [activity("Friday night futsal")] });
    const { client } = renderPage();
    await screen.findByRole("link", { name: /Friday night futsal/ });
    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(calls.recommendations).toBe(1);
  });

  it("keeps the tab in the URL and sends each tab's filters", async () => {
    const calls = backend();
    const { router } = renderPage("/?tab=free");
    expect(screen.getByRole("tab", { name: "Free only" })).toHaveAttribute("aria-selected", "true");
    expect(
      await screen.findByText("No free activities in Selangor · Petaling Jaya right now."),
    ).toBeInTheDocument();
    expect(calls.activities.at(-1)?.searchParams.get("price")).toBe("free");

    await userEvent.setup().click(screen.getByRole("tab", { name: "This weekend" }));
    expect(router.state.location.search).toBe("?tab=thisWeekend");
    await screen.findByText("Nothing on in Selangor · Petaling Jaya this weekend.");
    const weekend = calls.activities.at(-1)?.searchParams;
    expect(weekend?.get("area_id")).toBe(PJ);
    expect(weekend?.get("from_at")).toMatch(/T16:00:00\.000Z$/); // Saturday 00:00 in Malaysia
    expect(weekend?.get("until_at")).toMatch(/T16:00:00\.000Z$/);

    await userEvent.setup().click(screen.getByRole("tab", { name: "For You" }));
    expect(router.state.location.search).toBe("");
  });

  it("loads more of a feed", async () => {
    const calls = backend({
      feed: (url) =>
        url.searchParams.get("cursor") === "page-2"
          ? page([activity("Second page game")])
          : page([activity("First page game")], "page-2"),
    });
    renderPage("/?tab=nearby");
    await screen.findByRole("link", { name: /First page game/ });
    await userEvent.setup().click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: /Second page game/ })).toBeVisible();
    expect(screen.getByRole("link", { name: /First page game/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    expect(calls.activities.at(-1)?.searchParams.get("limit")).toBe("20");
  });

  it("shows the home area as a link to Settings, not a control on the page", async () => {
    backend();
    renderPage();
    // Owner, T-W1.07: For You never changes the area; on phone only the area name shows.
    const link = await screen.findByRole("link", {
      name: "Your area: Selangor · Petaling Jaya. Change it in Settings",
    });
    expect(link).toHaveAttribute("href", "/settings/account");
    expect(within(link).getByText("Petaling Jaya")).toHaveClass("md:hidden");
    expect(within(link).getByText("Selangor · Petaling Jaya")).toHaveClass("hidden", "md:inline");
    expect(screen.queryByRole("button", { name: /Selangor|Petaling/ })).not.toBeInTheDocument();
  });

  it("opens Search with the trimmed term on Enter", async () => {
    backend();
    const user = userEvent.setup();
    const { router } = renderPage();
    await screen.findByRole("link", { name: /^Your area: / });

    const search = screen.getByRole("searchbox", { name: "Search" });
    expect(search).toBeEnabled();
    expect(search).toHaveAttribute("enterkeyhint", "search");
    expect(search).toHaveAttribute("maxlength", "80");
    expect(search).toHaveAttribute("placeholder", "Search activities");
    // Ctrl/Cmd+K focuses it.
    await user.keyboard("{Control>}k{/Control}");
    expect(search).toHaveFocus();
    // Typing sends nothing; Enter navigates.
    await user.type(search, "  doubles night  ");
    expect(router.state.location.pathname).toBe("/");
    await user.keyboard("{Enter}");
    expect(router.state.location.pathname).toBe("/search");
    expect(router.state.location.search).toBe("?q=doubles+night");
  });

  it("is translated into Chinese", async () => {
    initI18n("zh-CN");
    backend();
    renderPage();
    expect(screen.getByRole("searchbox", { name: "搜索" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "附近" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "为你推荐" })).toBeInTheDocument();
    expect(
      await screen.findByText("Selangor · Petaling Jaya 附近暂时没有你置顶类别的活动。"),
    ).toBeVisible();
  });
});
