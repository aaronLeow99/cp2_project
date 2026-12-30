import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { SEARCH_DEBOUNCE } from "../features/activities/explore-filters";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { ExploreRoute } from "./ExploreRoute";

const SELANGOR = "fixture-selangor";
const PJ = "fixture-pj";
const SHAH_ALAM = "fixture-shah-alam";
const VIEWER = "fixture-viewer";
const profile = {
  id: VIEWER,
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada",
  bio: null,
  home_area_id: PJ as string | null,
  interests: ["fitness-wellness", "sports", "tabletop-games"].map((code) => ({
    category_id: `cat-${code}`,
  })),
  home_point: null,
  consents: [],
};
const regions = [
  { id: SELANGOR, parent_id: null, level: "state", code: "sgr", name: "Selangor", sort_order: 1 },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
  {
    id: SHAH_ALAM,
    parent_id: SELANGOR,
    level: "area",
    code: "sa",
    name: "Shah Alam",
    sort_order: 1,
  },
];
const category = (code: string, name: string, sort_order: number) => ({
  id: `cat-${code}`,
  code,
  name,
  icon: "circle",
  is_pilot: false,
  is_outdoor: false,
  asks_level: true,
  sort_order,
});
const categories = [
  category("fitness-wellness", "Fitness & Wellness", 0),
  category("sports", "Sports", 1),
  category("tabletop-games", "Tabletop Games", 2),
  category("video-games", "Video Games", 3),
];

function activity(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    public_slug: `slug-${id}`,
    organiser_id: "fixture-host",
    organiser_name: "Mei Ling",
    visibility: "public",
    payment_note: null,
    category_id: "cat-sports",
    title: `Game ${id}`,
    description: null,
    starts_at: "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    waitlist_capacity: 4,
    fee_minor_units: 0,
    currency: "MYR",
    level: "all_levels",
    status: "published",
    version: 1,
    cancelled_at: null,
    confirmed_count: 3,
    waitlist_count: 0,
    venue: {
      id: "fixture-venue",
      name: "SS2 hall",
      area_id: PJ,
      address: null,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: "area",
      maps_url: null,
    },
    ...overrides,
  };
}

/** The server's `viewer` for a card (T-W3.02); the tags read only its role. */
function seenAs(role: string) {
  return { viewer: { role, actions: [], join_blocked: null, rsvp: null } };
}

type Page = {
  items: ReturnType<typeof activity>[];
  next_cursor: string | null;
  total_count?: number;
};

function backend({
  pages = [{ items: [activity("a1")], next_cursor: null }] as Page[],
  listStatus = 200,
  region = null as string | null,
  /** The number of matches, when the test needs it to depend on the filters. */
  count = undefined as ((query: URLSearchParams) => number) | undefined,
} = {}) {
  const calls = { lists: [] as URLSearchParams[], recommendations: 0 };
  server.use(
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: categories })),
    http.get("*/api/v1/users/me/settings", () =>
      HttpResponse.json({ locale: "en", theme: "system", browse_region_id: region }),
    ),
    http.get("*/api/v1/users/me/category-prefs", () =>
      HttpResponse.json({
        category_ids: ["cat-fitness-wellness", "cat-sports", "cat-tabletop-games"],
      }),
    ),
    http.get("*/api/v1/activities", ({ request }) => {
      const query = new URL(request.url).searchParams;
      calls.lists.push(query);
      if (listStatus !== 200) return HttpResponse.json({}, { status: listStatus });
      if (count) {
        const total = count(query);
        const items = total ? [activity(`of-${total}`)] : [];
        return HttpResponse.json({ items, next_cursor: null, total_count: total });
      }
      const index = query.get("cursor") ? Number(query.get("cursor")) : 0;
      return HttpResponse.json(pages[index] ?? { items: [], next_cursor: null });
    }),
    http.all("*/api/v1/recommendations*", () => {
      calls.recommendations += 1;
      return HttpResponse.json({});
    }),
  );
  return calls;
}

function renderPage(url = "/explore", user = profile) {
  const router = createMemoryRouter([{ path: "/explore", element: <ExploreRoute /> }], {
    initialEntries: [url],
  });
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, user);
  const view = renderWithProviders(<RouterProvider router={router} />, client);
  const search = () => new URLSearchParams(router.state.location.search);
  return { ...view, search, router };
}

const tabNames = (hidden = false) =>
  screen.getAllByRole("tab", { hidden }).map((tab) => tab.textContent);

const CSRF = "fixture-csrf";

describe("ExploreRoute", () => {
  // Loaded on demand: compiled here first, so a full parallel run does not spend findBy's 1 s on it.
  beforeAll(() => import("../features/activities/components/PinsDialog"));

  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    initI18n("en");
    vi.useRealTimers();
  });

  it("shows All first, then the pins in order, in the browse region, with no recommendation calls", async () => {
    const calls = backend({ region: PJ });
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "Explore" })).toBeInTheDocument();
    await waitFor(() =>
      expect(tabNames()).toEqual(["All", "Fitness & Wellness", "Sports", "Tabletop Games"]),
    );
    expect(screen.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("link", { name: /Game a1/ })).toBeInTheDocument();
    // The page names the region; the server applies it, and there is no control for it here.
    expect(await screen.findByText("Activities in Petaling Jaya, Selangor")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Area|Petaling/ })).not.toBeInTheDocument();
    expect(calls.lists[0]?.toString()).toBe("browse=true&limit=20");
    expect(calls.recommendations).toBe(0);
  });

  it("applies category, date and level at once, in the URL and in Kuala Lumpur time", async () => {
    // Friday 18 Dec 2026, 23:30 in Kuala Lumpur (15:30 UTC).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:30:00Z"));
    const calls = backend({ count: (query) => (query.has("level") ? 1 : 12) });
    const user = userEvent.setup();
    const { search } = renderPage();
    expect(await screen.findByText("12 activities")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Category" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Video Games" }));
    expect(Object.fromEntries(search())).toEqual({ cat: "video-games" });
    // The same choice as the tabs: a category that is not pinned gets one while it is chosen.
    expect(screen.getByRole("tab", { name: "Video Games" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Date" }));
    await user.click(await screen.findByRole("button", { name: "Tomorrow" }));
    await user.click(screen.getByRole("button", { name: "Level" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Beginner" }));
    expect(Object.fromEntries(search())).toEqual({
      cat: "video-games",
      from: "2026-12-19",
      to: "2026-12-19",
      level: "beginner",
    });
    expect(await screen.findByText("1 activity")).toBeInTheDocument();
    expect(Object.fromEntries(calls.lists.at(-1)!)).toEqual({
      browse: "true",
      category_id: "cat-video-games",
      from_at: "2026-12-18T16:00:00.000Z",
      until_at: "2026-12-19T16:00:00.000Z",
      level: "beginner",
      limit: "20",
    });
    // The buttons say what is chosen, and the first row takes it away.
    await user.click(screen.getByRole("button", { name: "Level: Beginner" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Any level" }));
    expect(search().has("level")).toBe(false);
  });

  it("takes one day from the calendar, but not a day that has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:30:00Z"));
    backend();
    const user = userEvent.setup();
    const { search } = renderPage();
    await user.click(await screen.findByRole("button", { name: "Date" }));
    const day = await screen.findByLabelText("On one day");
    expect(day).toHaveAttribute("min", "2026-12-18");
    fireEvent.change(day, { target: { value: "0002-12-22" } });
    expect(search().toString()).toBe("");
    fireEvent.change(day, { target: { value: "2026-12-22" } });
    expect(Object.fromEntries(search())).toEqual({ from: "2026-12-22", to: "2026-12-22" });
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Date: Tue, 22 Dec" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove filter: Tue, 22 Dec" })).toBeInTheDocument();
  });

  it("searches while typing, after a short wait, and keeps the text and the filters", async () => {
    const calls = backend();
    const user = userEvent.setup();
    const { search } = renderPage("/explore?price=free");
    const field = await screen.findByRole("searchbox", { name: "Search" });
    await screen.findByRole("link", { name: /Game a1/ });
    const before = calls.lists.length;

    await user.type(field, " doubles ");
    expect(search().has("q")).toBe(false);
    await waitFor(() => expect(search().get("q")).toBe("doubles"));
    await waitFor(() => expect(calls.lists.at(-1)?.get("q")).toBe("doubles"));
    // One request for the word, not one per letter, and the text stays as it was typed.
    expect(calls.lists).toHaveLength(before + 1);
    expect(field).toHaveValue(" doubles ");
    expect(search().get("price")).toBe("free");

    // Enter does not wait; the clear button empties the field and keeps the focus in it.
    await user.type(field, "match{Enter}");
    expect(search().get("q")).toBe("doubles match");
    await user.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(search().has("q")).toBe(false);
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
  });

  it("does not search while an input method is composing a word", async () => {
    const calls = backend();
    const { search } = renderPage();
    const field = await screen.findByRole("searchbox", { name: "Search" });
    fireEvent.compositionStart(field);
    fireEvent.input(field, { target: { value: "yu mao" }, isComposing: true });
    await new Promise((resolve) => setTimeout(resolve, SEARCH_DEBOUNCE + 100));
    expect(search().has("q")).toBe(false);
    fireEvent.input(field, { target: { value: "羽毛球" }, isComposing: true });
    fireEvent.compositionEnd(field);
    await waitFor(() => expect(search().get("q")).toBe("羽毛球"));
    // The request follows the address. Left open, it could reach the next test's backend.
    await waitFor(() => expect(calls.lists.at(-1)?.get("q")).toBe("羽毛球"));
  });

  it("explains a term that is too short or too long and does not send it", async () => {
    const calls = backend();
    const { unmount } = renderPage("/explore?q=%20a%20");
    expect(await screen.findByText("Type at least 2 characters.")).toBeVisible();
    await screen.findByRole("link", { name: /Game a1/ });
    unmount();
    renderPage(`/explore?q=${"x".repeat(81)}`);
    expect(await screen.findByText("Use 80 characters or fewer.")).toBeVisible();
    await screen.findByRole("link", { name: /Game a1/ });
    expect(calls.lists.some((query) => query.has("q"))).toBe(false);
  });

  it("shows the term of an address that changes from elsewhere", async () => {
    backend();
    const { router } = renderPage("/explore?q=doubles");
    const field = await screen.findByRole("searchbox", { name: "Search" });
    expect(field).toHaveValue("doubles");
    await act(() => router.navigate("/explore?q=futsal"));
    await waitFor(() => expect(field).toHaveValue("futsal"));
  });

  it("opens a shared link with an unpinned category as a temporary tab", async () => {
    backend();
    renderPage("/explore?cat=video-games");
    const tab = await screen.findByRole("tab", { name: "Video Games" });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(tabNames()).toEqual([
      "All",
      "Fitness & Wellness",
      "Sports",
      "Tabletop Games",
      "Video Games",
    ]);
  });

  it("drops an unknown category, an old area, a bad price and bad days from the URL", async () => {
    const calls = backend();
    const { search } = renderPage(
      "/explore?cat=curling&area=nowhere&price=cheap&from=2026-12-20&to=2026-12-19",
    );
    await waitFor(() => expect(search().toString()).toBe(""));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true"),
    );
    await waitFor(() => expect(calls.lists.length).toBeGreaterThan(0));
    // No request ever carried the bad values.
    for (const query of calls.lists) expect(query.toString()).toBe("browse=true&limit=20");
  });

  it("tags activities the viewer hosts or has joined, and nothing else", async () => {
    backend({
      pages: [
        {
          items: [
            activity("hosted", seenAs("host")),
            activity("joined", seenAs("member")),
            activity("waiting", seenAs("waitlisted")),
            activity("open", seenAs("visitor")),
          ],
          next_cursor: null,
        },
      ],
    });
    renderPage();
    const card = async (title: string) => screen.findByRole("link", { name: new RegExp(title) });
    await waitFor(async () => expect(await card("Game joined")).toHaveTextContent("Joined"));
    expect(await card("Game hosted")).toHaveTextContent("Hosting");
    // A waitlisted place and an open activity get no tag.
    expect(screen.getAllByText("Joined")).toHaveLength(1);
    expect(screen.getAllByText("Hosting")).toHaveLength(1);
  });

  it("saves the interests and pins together, then shows the confirmed tabs", async () => {
    backend();
    const saves: unknown[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(profile)),
      http.put("*/api/v1/users/me/categories", async ({ request }) => {
        const body = (await request.json()) as { pins: string[] };
        saves.push({ body, csrf: request.headers.get("X-CSRF-Token") });
        await held;
        server.use(
          http.get("*/api/v1/users/me/category-prefs", () =>
            HttpResponse.json({ category_ids: body.pins }),
          ),
        );
        return HttpResponse.json(body);
      }),
    );
    const user = userEvent.setup();
    renderPage();

    const plus = await screen.findByRole("button", { name: "Edit pinned activity types" });
    await waitFor(() => expect(plus).toBeEnabled());
    await user.click(plus);
    const dialog = await screen.findByRole("dialog", { name: "Pinned activity types" });
    for (const name of ["Sports", "Tabletop Games"])
      await user.click(within(dialog).getByRole("checkbox", { name: `Pin ${name}` }));
    await user.click(within(dialog).getByRole("button", { name: "Add interest in Video Games" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Pin Video Games" }));
    await user.click(within(dialog).getByRole("button", { name: "Move Video Games up" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(saves).toEqual([
        {
          body: {
            interests: [...profile.interests, { category_id: "cat-video-games" }],
            pins: ["cat-video-games", "cat-fitness-wellness"],
          },
          csrf: CSRF,
        },
      ]),
    );
    expect(tabNames(true)).toEqual(["All", "Fitness & Wellness", "Sports", "Tabletop Games"]);
    expect(dialog).toBeVisible();
    release();
    await waitFor(() => expect(tabNames()).toEqual(["All", "Video Games", "Fitness & Wellness"]));
    await waitFor(() => expect(plus).toHaveFocus());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the pending edit available when saving fails", async () => {
    backend();
    server.use(
      http.put("*/api/v1/users/me/categories", () =>
        HttpResponse.json(
          { error: { code: "INVALID_CATEGORY_PREFS", message: "x" } },
          { status: 422 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderPage();

    const plus = await screen.findByRole("button", { name: "Edit pinned activity types" });
    await waitFor(() => expect(plus).toBeEnabled());
    await user.click(plus);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("checkbox", { name: "Pin Fitness & Wellness" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save your pinned activity types.",
    );
    expect(tabNames(true)).toEqual(["All", "Fitness & Wellness", "Sports", "Tabletop Games"]);
    expect(dialog).toBeVisible();
    expect(
      within(dialog).getByRole("checkbox", { name: "Pin Fitness & Wellness" }),
    ).not.toBeChecked();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("loads more with the cursor", async () => {
    const calls = backend({
      pages: [
        { items: [activity("a1")], next_cursor: "1", total_count: 2 },
        { items: [activity("a2")], next_cursor: null, total_count: 2 },
      ],
    });
    const user = userEvent.setup();
    renderPage();
    // The count is of the whole result, not of the cards shown so far.
    expect(await screen.findByText("2 activities")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: /Game a2/ })).toBeInTheDocument();
    expect(screen.getByText("2 activities")).toHaveFocus();
    expect(calls.lists.at(-1)?.get("cursor")).toBe("1");
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("shows each filter in use as a pill that removes it, and moves the focus on", async () => {
    backend();
    const user = userEvent.setup();
    const { search } = renderPage(
      "/explore?q=doubles&cat=sports&level=beginner&weekend=1&time=evening&max=1000&seats=2&sort=fee_asc",
    );
    await screen.findByRole("button", { name: "Remove filter: Sports" });
    const pills = () =>
      within(screen.getByRole("list", { name: "Filters in use" }))
        .getAllByRole("button")
        .map((button) => button.textContent);
    expect(pills()).toEqual([
      "Sports",
      "Beginner",
      "This weekend",
      "Evening",
      "Up to RM 10",
      "2 or more seats left",
      "Clear all",
    ]);
    await user.click(screen.getByRole("button", { name: "Remove filter: This weekend" }));
    expect(search().has("weekend")).toBe(false);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Remove filter: Evening" })).toHaveFocus(),
    );
    // The search text and the order are not filters: they stay.
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(Object.fromEntries(search())).toEqual({ q: "doubles", sort: "fee_asc" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Filters" })).toHaveFocus());
    expect(screen.queryByRole("list", { name: "Filters in use" })).not.toBeInTheDocument();
  });

  it("offers Clear all only from two filters on", async () => {
    backend();
    renderPage("/explore?level=beginner");
    await screen.findByRole("button", { name: "Remove filter: Beginner" });
    expect(screen.queryByRole("button", { name: "Clear all" })).not.toBeInTheDocument();
  });

  it("applies the Filters sheet at once, with the count on its button", async () => {
    const calls = backend({ count: (query) => (query.has("time_of_day") ? 3 : 12) });
    const user = userEvent.setup();
    const { search } = renderPage("/explore?cat=sports");
    await user.click(await screen.findByRole("button", { name: "Filters" }));
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    const press = (name: string) => user.click(within(sheet).getByRole("button", { name }));

    await user.click(within(sheet).getByRole("switch", { name: "This weekend" }));
    await press("Free");
    await press("2 or more");
    await press("Most seats left");
    expect(Object.fromEntries(search())).toEqual({
      cat: "sports",
      open: "filters",
      weekend: "1",
      price: "free",
      seats: "2",
      sort: "seats_desc",
    });
    await within(sheet).findByRole("button", { name: "Show 12 activities" });
    await press("Evening");
    await press("Up to RM 20");
    await user.click(await within(sheet).findByRole("button", { name: "Show 3 activities" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Closing goes one step back in the history, and what was chosen stays.
    await waitFor(() =>
      expect(Object.fromEntries(search())).toEqual({
        cat: "sports",
        weekend: "1",
        time: "evening",
        max: "2000",
        seats: "2",
        sort: "seats_desc",
      }),
    );
    // An upper price replaces Free. The order is not counted as a filter.
    expect(screen.getByRole("button", { name: "Filters (4 selected)" })).toHaveFocus();
    expect(Object.fromEntries(calls.lists.at(-1)!)).toEqual({
      browse: "true",
      category_id: "cat-sports",
      weekend: "true",
      time_of_day: "evening",
      max_fee_minor_units: "2000",
      min_seats_left: "2",
      sort: "seats_desc",
      limit: "20",
    });
  });

  it("keeps the old cards, dimmed, until the changed list is there", async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    backend({ count: () => 12 });
    const user = userEvent.setup();
    renderPage();
    const card = await screen.findByRole("link", { name: /Game of-12/ });
    server.use(
      http.get("*/api/v1/activities", async () => {
        await held;
        return HttpResponse.json({ items: [activity("new")], next_cursor: null, total_count: 1 });
      }),
    );
    await user.click(screen.getByRole("tab", { name: "Sports" }));
    expect(card).toBeInTheDocument();
    expect(card.closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");
    answer();
    expect(await screen.findByRole("link", { name: /Game new/ })).toBeInTheDocument();
    expect(card).not.toBeInTheDocument();
    expect(document.querySelector("[aria-busy=true]")).toBeNull();
  });

  it("says which filter to remove when nothing matches, most found first", async () => {
    const calls = backend({
      count: (query) => {
        if (!query.has("level")) return 4;
        if (!query.has("q")) return 9;
        return 0;
      },
    });
    const user = userEvent.setup();
    const { search } = renderPage("/explore?q=doubles&cat=sports&level=beginner&weekend=1");
    const advice = await screen.findByRole("list", { name: "Filters to remove" });
    expect(screen.getByText("0 activities")).toBeInTheDocument();
    expect(
      within(advice)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([
      "Remove “Search: doubles” to see 9 activities",
      "Remove “Beginner” to see 4 activities",
    ]);
    // The numbers cost one card each, not a page.
    expect(calls.lists.slice(1).every((query) => query.get("limit") === "1")).toBe(true);
    await user.click(within(advice).getByRole("button", { name: /Beginner/ }));
    expect(Object.fromEntries(search())).toEqual({ q: "doubles", cat: "sports", weekend: "1" });
    expect(await screen.findByRole("link", { name: /Game of-4/ })).toBeInTheDocument();
  });

  it("offers Clear all when no single filter is enough", async () => {
    backend({ count: (query) => (query.has("level") || query.has("weekend") ? 0 : 5) });
    const user = userEvent.setup();
    const { search } = renderPage("/explore?level=beginner&weekend=1");
    const text = await screen.findByText(/Removing one filter is not enough/);
    await user.click(within(text.parentElement!).getByRole("button", { name: "Clear all" }));
    expect(search().toString()).toBe("");
    expect(await screen.findByRole("link", { name: /Game of-5/ })).toBeInTheDocument();
  });

  it("says that nothing is planned when the region itself is empty", async () => {
    backend({ count: () => 0, region: SELANGOR });
    const { unmount } = renderPage();
    expect(await screen.findByText("Nothing is planned in Selangor yet.")).toBeInTheDocument();
    unmount();
    renderPage("/explore?level=beginner");
    expect(await screen.findByText("Nothing is planned in Selangor yet.")).toBeInTheDocument();
  });

  it("shows an error with Retry", async () => {
    const calls = backend({ listStatus: 500 });
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load activities.");
    const before = calls.lists.length;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(calls.lists.length).toBe(before + 1));
  });

  it("renders the filters in Malay and Chinese", async () => {
    backend();
    initI18n("ms");
    const { unmount } = renderPage("/explore?time=evening");
    expect(await screen.findByRole("tab", { name: "Semua" })).toBeInTheDocument();
    expect(await screen.findByText("Aktiviti di Malaysia")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tahap" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Buang penapis: Malam" })).toBeInTheDocument();
    unmount();

    initI18n("zh-CN");
    renderPage("/explore?from=2099-12-21&to=2099-12-23");
    expect(await screen.findByRole("tab", { name: "全部" })).toBeInTheDocument();
    expect(await screen.findByText("马来西亚的活动")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^移除筛选：12月21日/ })).toBeInTheDocument();
  });
});
