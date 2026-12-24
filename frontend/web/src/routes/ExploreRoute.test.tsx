import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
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

type Page = { items: ReturnType<typeof activity>[]; next_cursor: string | null };

function backend({
  pages = [{ items: [activity("a1")], next_cursor: null }] as Page[],
  listStatus = 200,
} = {}) {
  const calls = { lists: [] as URLSearchParams[], recommendations: 0 };
  server.use(
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: categories })),
    http.get("*/api/v1/users/me/category-prefs", () =>
      HttpResponse.json({
        category_ids: ["cat-fitness-wellness", "cat-sports", "cat-tabletop-games"],
      }),
    ),
    http.get("*/api/v1/activities", ({ request }) => {
      const query = new URL(request.url).searchParams;
      calls.lists.push(query);
      if (listStatus !== 200) return HttpResponse.json({}, { status: listStatus });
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
  return { ...view, search };
}

const tabNames = (hidden = false) =>
  screen.getAllByRole("tab", { hidden }).map((tab) => tab.textContent);
const areaChip = () => screen.getByRole("button", { name: /^Area: / });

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

  it("shows All first, then the pins in order, in the home area, with no recommendation calls", async () => {
    const calls = backend();
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "Explore" })).toBeInTheDocument();
    await waitFor(() =>
      expect(tabNames()).toEqual(["All", "Fitness & Wellness", "Sports", "Tabletop Games"]),
    );
    expect(screen.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("link", { name: /Game a1/ })).toBeInTheDocument();
    await waitFor(() => expect(areaChip()).toHaveAccessibleName("Area: Selangor · Petaling Jaya"));
    expect(calls.lists[0]?.get("area_id")).toBe(PJ);
    expect(calls.lists[0]?.has("category_id")).toBe(false);
    expect(calls.lists[0]?.get("limit")).toBe("20");
    expect(calls.recommendations).toBe(0);
  });

  it("keeps the category, days and price in the URL and sends them in Kuala Lumpur time", async () => {
    // Friday 18 Dec 2026, 23:30 in Kuala Lumpur (15:30 UTC).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:30:00Z"));
    const calls = backend();
    const user = userEvent.setup();
    const { search } = renderPage();

    await user.click(await screen.findByRole("tab", { name: "Sports" }));
    expect(search().get("cat")).toBe("sports");
    await user.click(screen.getByRole("button", { name: "This weekend" }));
    await user.click(screen.getByRole("button", { name: "Free" }));
    expect(Object.fromEntries(search())).toEqual({
      cat: "sports",
      from: "2026-12-19",
      to: "2026-12-20",
      price: "free",
    });
    expect(screen.getByRole("button", { name: "This weekend" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() => expect(calls.lists.at(-1)?.get("price")).toBe("free"));
    const last = calls.lists.at(-1)!;
    expect(last.get("category_id")).toBe("cat-sports");
    expect(last.get("from_at")).toBe("2026-12-18T16:00:00.000Z");
    expect(last.get("until_at")).toBe("2026-12-20T16:00:00.000Z");

    await user.click(screen.getByRole("button", { name: "Any time" }));
    await user.click(screen.getByRole("tab", { name: "All" }));
    expect(Object.fromEntries(search())).toEqual({ price: "free" });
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

  it("drops an unknown category, area, price or day range from the URL", async () => {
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
    for (const query of calls.lists) {
      expect(query.has("price")).toBe(false);
      expect(query.has("from_at")).toBe(false);
      expect(query.get("area_id")).toBe(PJ);
    }
  });

  it("uses the area from the URL over the home area, and All areas without either", async () => {
    const calls = backend();
    const { unmount } = renderPage(`/explore?area=${SELANGOR}`);
    await waitFor(() => expect(areaChip()).toHaveAccessibleName("Area: All of Selangor"));
    await waitFor(() => expect(calls.lists[0]?.get("area_id")).toBe(SELANGOR));
    unmount();

    const other = backend();
    renderPage("/explore", { ...profile, home_area_id: null });
    await waitFor(() => expect(areaChip()).toHaveAccessibleName("Area: All areas"));
    await waitFor(() => expect(other.lists.length).toBeGreaterThan(0));
    expect(other.lists[0]?.has("area_id")).toBe(false);
  });

  it("picks an area from the picker, state first, and returns focus to the chip", async () => {
    const calls = backend();
    const user = userEvent.setup();
    const { search } = renderPage("/explore?cat=sports");
    const chip = await screen.findByRole("button", { name: "Area: Selangor · Petaling Jaya" });
    // On phone the chip shows only the area name; the full name is in its accessible name.
    expect(within(chip).getByText("Petaling Jaya")).toHaveClass("md:hidden");
    expect(chip).toHaveAttribute("aria-haspopup", "dialog");

    await user.click(chip);
    let picker = await screen.findByRole("dialog", { name: "Choose an area" });
    // It opens on the state of the current area, with that area marked.
    expect(within(picker).getByRole("button", { name: "Petaling Jaya" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await user.click(within(picker).getByRole("button", { name: "Back to states" }));
    expect(within(picker).getByRole("button", { name: "All areas" })).toHaveFocus();
    await user.click(within(picker).getByRole("button", { name: "Selangor" }));
    expect(within(picker).getByRole("button", { name: "All of Selangor" })).toHaveFocus();
    await user.click(within(picker).getByRole("button", { name: "Shah Alam" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(Object.fromEntries(search())).toEqual({ cat: "sports", area: SHAH_ALAM });
    const moved = screen.getByRole("button", { name: "Area: Selangor · Shah Alam" });
    expect(moved).toHaveFocus();
    await waitFor(() => expect(calls.lists.at(-1)?.get("area_id")).toBe(SHAH_ALAM));

    // A whole state, then every area.
    await user.click(moved);
    picker = await screen.findByRole("dialog", { name: "Choose an area" });
    await user.click(within(picker).getByRole("button", { name: "All of Selangor" }));
    await waitFor(() => expect(search().get("area")).toBe(SELANGOR));
    await waitFor(() => expect(calls.lists.at(-1)?.get("area_id")).toBe(SELANGOR));
    await user.click(screen.getByRole("button", { name: "Area: All of Selangor" }));
    picker = await screen.findByRole("dialog", { name: "Choose an area" });
    await user.click(within(picker).getByRole("button", { name: "Back to states" }));
    await user.click(within(picker).getByRole("button", { name: "All areas" }));
    await waitFor(() => expect(search().get("area")).toBe("all"));
    expect(screen.getByRole("button", { name: "Area: All areas" })).toBeInTheDocument();
    await waitFor(() => expect(calls.lists.at(-1)?.has("area_id")).toBe(false));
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
        { items: [activity("a1")], next_cursor: "1" },
        { items: [activity("a2")], next_cursor: null },
      ],
    });
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("Showing 1 activity")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: /Game a2/ })).toBeInTheDocument();
    expect(screen.getByText("2 activities")).toHaveFocus();
    expect(calls.lists.at(-1)?.get("cursor")).toBe("1");
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("offers Clear filters on an empty list and keeps the category", async () => {
    backend({ pages: [{ items: [], next_cursor: null }] });
    const user = userEvent.setup();
    const { search } = renderPage(
      `/explore?cat=sports&area=${SELANGOR}&price=paid&from=2099-12-19&to=2099-12-20`,
    );
    expect(await screen.findByText("No activities match these filters.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(Object.fromEntries(search())).toEqual({ cat: "sports" });
  });

  it("applies days and price from the Filters sheet and returns focus to its button", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:30:00Z"));
    const calls = backend();
    const user = userEvent.setup();
    const { search } = renderPage("/explore?cat=sports");

    const open = await screen.findByRole("button", { name: "Filters" });
    expect(open).toHaveAttribute("aria-haspopup", "dialog");
    await user.click(open);
    let sheet = await screen.findByRole("dialog", { name: "Filters" });
    await user.click(within(sheet).getByRole("button", { name: "This weekend" }));
    await user.click(within(sheet).getByRole("button", { name: "Free" }));
    // Nothing changes until Apply.
    expect(Object.fromEntries(search())).toEqual({ cat: "sports" });
    await user.click(within(sheet).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(Object.fromEntries(search())).toEqual({
      cat: "sports",
      from: "2026-12-19",
      to: "2026-12-20",
      price: "free",
    });
    const counted = screen.getByRole("button", { name: "Filters (2 selected)" });
    expect(counted).toHaveFocus();
    await waitFor(() => expect(calls.lists.at(-1)?.get("price")).toBe("free"));

    // Clear resets the sheet's choice; closing without Apply keeps the URL.
    await user.click(counted);
    sheet = await screen.findByRole("dialog", { name: "Filters" });
    await user.click(within(sheet).getByRole("button", { name: "Clear" }));
    expect(within(sheet).getByRole("button", { name: "Any time" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(search().get("price")).toBe("free");

    // Clear, then Apply, removes both.
    await user.click(screen.getByRole("button", { name: "Filters (2 selected)" }));
    sheet = await screen.findByRole("dialog", { name: "Filters" });
    await user.click(within(sheet).getByRole("button", { name: "Clear" }));
    await user.click(within(sheet).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(Object.fromEntries(search())).toEqual({ cat: "sports" }));
    expect(screen.getByRole("button", { name: "Filters" })).toHaveFocus();
  });

  it("shows days that match no preset as custom dates, cleared with their button", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:30:00Z"));
    const calls = backend();
    const user = userEvent.setup();
    const { search } = renderPage("/explore?cat=sports&from=2026-12-21&to=2026-12-23");

    const when = await screen.findByRole("group", { name: "When" });
    expect(within(when).getByText("Custom dates: Mon, 21 Dec – Wed, 23 Dec")).toBeInTheDocument();
    for (const preset of ["Any time", "Today", "This weekend", "Next 7 days"])
      expect(within(when).getByRole("button", { name: preset })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    await waitFor(() =>
      expect(calls.lists.at(-1)?.get("until_at")).toBe("2026-12-23T16:00:00.000Z"),
    );

    await user.click(
      within(when).getByRole("button", { name: "Clear custom dates Mon, 21 Dec – Wed, 23 Dec" }),
    );
    expect(Object.fromEntries(search())).toEqual({ cat: "sports" });
    expect(within(when).queryByText(/Custom dates/)).not.toBeInTheDocument();
    expect(within(when).getByRole("button", { name: "Any time" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("shows one custom day without a range, and in the Filters sheet", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:30:00Z"));
    backend();
    const user = userEvent.setup();
    const { search } = renderPage("/explore?from=2026-12-22&to=2026-12-22");
    await user.click(await screen.findByRole("button", { name: "Filters (1 selected)" }));
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    expect(within(sheet).getByText("Custom dates: Tue, 22 Dec")).toBeInTheDocument();
    // In the sheet, clearing changes the sheet's choice; Apply writes it.
    await user.click(within(sheet).getByRole("button", { name: "Clear custom dates Tue, 22 Dec" }));
    expect(search().get("from")).toBe("2026-12-22");
    await user.click(within(sheet).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(search().toString()).toBe(""));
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
    const { unmount } = renderPage();
    expect(await screen.findByRole("tab", { name: "Semua" })).toBeInTheDocument();
    const when = screen.getByRole("group", { name: "Bila" });
    expect(within(when).getByRole("button", { name: "7 hari akan datang" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Harga" })).toHaveTextContent("Berbayar");
    expect(screen.getByRole("button", { name: "Penapis" })).toBeInTheDocument();
    unmount();

    const custom = renderPage("/explore?from=2099-12-21&to=2099-12-23");
    expect(
      await screen.findByText("Tarikh tersuai: Isn, 21 Dis – Rab, 23 Dis"),
    ).toBeInTheDocument();
    custom.unmount();

    initI18n("zh-CN");
    renderPage("/explore", { ...profile, home_area_id: null });
    expect(await screen.findByRole("tab", { name: "全部" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "本周末" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "地区: 所有地区" })).toBeInTheDocument(),
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "地区: 所有地区" }));
    const picker = await screen.findByRole("dialog", { name: "选择地区" });
    await userEvent.setup().click(within(picker).getByRole("button", { name: "Selangor" }));
    expect(within(picker).getByRole("button", { name: "整个 Selangor" })).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: "返回州列表" })).toBeInTheDocument();
    await userEvent.setup().keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await userEvent.setup().click(screen.getByRole("button", { name: "筛选" }));
    const sheet = await screen.findByRole("dialog", { name: "筛选" });
    expect(within(sheet).getByRole("button", { name: "应用" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "清除" })).toBeInTheDocument();
  });

  it("shows custom dates in Chinese", async () => {
    backend();
    initI18n("zh-CN");
    renderPage("/explore?from=2099-12-21&to=2099-12-23");
    expect(
      await screen.findByText("自定义日期：12月21日 周一 – 12月23日 周三"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "清除自定义日期 12月21日 周一 – 12月23日 周三" }),
    ).toBeInTheDocument();
  });
});
