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
  icon: "dumbbell",
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
  sort_order: index,
});
const categories = [category("fitness-wellness", 0), category("sports", 1)];

let serial = 0;
function activity(title: string, categoryId = "cat-fitness-wellness") {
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
    level: "all_levels",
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
  /** Cards per category id, as the server groups them. */
  sections?: Record<string, Item[]>;
  region?: string | null;
  rsvps?: Item[];
}

function backend({ picks = [], sections = {}, region = null, rsvps = [] }: Backend = {}) {
  const calls = {
    recommendations: [] as URL[],
    sections: [] as URL[],
    events: [] as {
      csrf: string | null;
      body: { events: { impression_id: string; type: string }[] };
    }[],
  };
  server.use(
    http.get("*/api/v1/users/me", () => HttpResponse.json(profile)),
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: categories })),
    http.get("*/api/v1/users/me/settings", () =>
      HttpResponse.json({ locale: "en", theme: "system", browse_region_id: region }),
    ),
    http.get("*/api/v1/users/me/rsvps", () => HttpResponse.json(page(rsvps))),
    http.get("*/api/v1/recommendations", ({ request }) => {
      calls.recommendations.push(new URL(request.url));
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
    http.get("*/api/v1/activities/home-sections", ({ request }) => {
      calls.sections.push(new URL(request.url));
      return HttpResponse.json({
        sections: Object.entries(sections).map(([category_id, items]) => ({ category_id, items })),
      });
    }),
  );
  return calls;
}

/**
 * Renders / with the session already loaded, as the route guards leave it, and inside <main>, as
 * the shell does. The toasts are a region too, outside <main>, and load whenever they are ready.
 */
function renderPage(path = "/") {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <main>
            <ForYouRoute />
          </main>
        ),
      },
      { path: "/explore", element: <p>Explore page</p> },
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

  it("shows For You, a section per category that has something, and the next games", async () => {
    const calls = backend({
      picks: [activity("Friday night futsal")],
      sections: {
        "cat-sports": [activity("Doubles night", "cat-sports")],
        "cat-fitness-wellness": [],
        "cat-unknown": [activity("Lost game", "cat-unknown")],
      },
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
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeInTheDocument();

    const picked = screen.getByRole("region", { name: "For You" });
    expect(
      await within(picked).findByRole("link", { name: /Friday night futsal/ }),
    ).toHaveAttribute("href", expect.stringMatching(/^\/a\/slug-\d+$/));
    const sports = await screen.findByRole("region", { name: "Sports" });
    expect(within(sports).getByRole("link", { name: /Doubles night/ })).toBeVisible();
    // "See all" opens Explore on that category; For You has none.
    expect(within(sports).getByRole("link", { name: "See all Sports" })).toHaveAttribute(
      "href",
      "/explore?cat=sports",
    );
    expect(within(picked).queryByRole("link", { name: /See all/ })).not.toBeInTheDocument();
    // An empty category, and one the catalogue does not have, are not shown.
    const shown = within(screen.getByRole("main")).getAllByRole("region");
    expect(shown.map((el) => el.getAttribute("aria-labelledby"))).toEqual([
      picked.getAttribute("aria-labelledby"),
      sports.getAttribute("aria-labelledby"),
    ]);
    // The tabs of the old page are gone.
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();

    const next = await screen.findByRole("link", { name: /Sunday board games/ });
    expect(next).toHaveAttribute("href", "/a/fixture-joined");
    expect(next).toHaveTextContent("Waitlist");
    expect(screen.getByRole("heading", { name: "Short a player?" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create activity" })).toHaveAttribute(
      "href",
      "/create",
    );
    // Both lists are in the browse region, which the server knows.
    expect(calls.recommendations.map((url) => url.search)).toEqual(["?browse=true"]);
    expect(calls.sections.map((url) => url.search)).toEqual(["?per_category=6"]);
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

  it.each([
    [null, "Malaysia"],
    [COUNTRY, "Malaysia"],
    [SELANGOR, "Selangor"],
    [PJ, "Petaling Jaya, Selangor"],
  ])("names the browse region when For You is empty (%s)", async (region, name) => {
    backend({ region });
    renderPage();
    expect(
      await screen.findByText(`Nothing for your interests in ${name} yet.`),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Explore all activities" })).toHaveAttribute(
      "href",
      "/explore",
    );
  });

  it("asks for the states without areas only when the region is one of them", async () => {
    backend({ region: "fixture-perlis" });
    const asked: string[] = [];
    server.use(
      http.get("*/api/v1/regions", ({ request }) => {
        const { search } = new URL(request.url);
        asked.push(search);
        const perlis = { ...regions[1], id: "fixture-perlis", code: "pls", name: "Perlis" };
        return HttpResponse.json({ items: search ? [...regions, perlis] : regions });
      }),
    );
    renderPage();
    expect(
      await screen.findByText("Nothing for your interests in Perlis yet."),
    ).toBeInTheDocument();
    expect(asked).toEqual(["", "?include_empty=true"]);
  });

  it("shows an error with Retry when the category sections fail, and keeps For You", async () => {
    backend({ picks: [activity("Friday night futsal")] });
    server.use(
      http.get("*/api/v1/activities/home-sections", () => HttpResponse.json({}, { status: 500 }), {
        once: true,
      }),
    );
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load activities.");
    expect(await screen.findByRole("link", { name: /Friday night futsal/ })).toBeVisible();
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("shows an error with Retry when picks fail", async () => {
    const calls = backend({ picks: "error" });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your picks.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(calls.recommendations).toHaveLength(2));
  });

  it.each([500, 503, "malformed"] as const)(
    "keeps the category cards and the upcoming games when For You fails (%s)",
    async (failure) => {
      backend({
        sections: { "cat-sports": [activity("Pinned doubles", "cat-sports")] },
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
        const picks = screen.getByRole("region", { name: "For You" });
        expect(await within(picks).findByRole("alert")).toHaveTextContent(
          "Could not load your picks.",
        );
        expect(await screen.findByRole("link", { name: /Pinned doubles/ })).toBeVisible();
        expect(await screen.findByRole("link", { name: /Upcoming board games/ })).toBeVisible();
        const user = userEvent.setup();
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
    expect(calls.recommendations).toHaveLength(1);
  });

  it("opens Explore's search from the field, and with Ctrl+K", async () => {
    backend();
    const user = userEvent.setup();
    const { router } = renderPage();
    const field = screen.getByRole("link", { name: "Search activities" });
    await user.click(field);
    expect(router.state.location).toMatchObject({
      pathname: "/explore",
      state: { focusSearch: true },
    });
    await act(() => router.navigate("/"));
    await user.keyboard("{Control>}k{/Control}");
    expect(router.state.location).toMatchObject({
      pathname: "/explore",
      state: { focusSearch: true },
    });
  });

  it("is translated into Chinese and Malay", async () => {
    backend();
    initI18n("zh-CN");
    const { unmount } = renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "首页" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "为你推荐" })).toBeInTheDocument();
    expect(await screen.findByText("马来西亚暂时没有符合你兴趣的活动。")).toBeVisible();
    unmount();
    initI18n("ms");
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Utama" })).toBeInTheDocument();
    expect(
      await screen.findByText("Belum ada aktiviti untuk minat anda di Malaysia."),
    ).toBeVisible();
  });
});
