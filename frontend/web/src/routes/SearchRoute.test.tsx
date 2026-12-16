import { screen, waitFor, within } from "@testing-library/react";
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
import { SearchRoute } from "./SearchRoute";

const SELANGOR = "fixture-selangor";
const PJ = "fixture-pj";
const profile = {
  id: "fixture-viewer",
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
const activity = {
  id: "a1",
  public_slug: "slug-a1",
  organiser_id: "fixture-host",
  organiser_name: "Mei Ling",
  visibility: "public",
  payment_note: null,
  category_id: "cat-badminton",
  title: "Doubles night",
  description: null,
  starts_at: "2099-12-19T12:00:00Z",
  ends_at: "2099-12-19T14:00:00Z",
  min_players: 4,
  max_players: 8,
  waitlist_capacity: 4,
  fee_minor_units: 0,
  currency: "MYR",
  skill_min: null,
  skill_max: null,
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
};

function backend(items = [activity]) {
  const calls = { lists: [] as URLSearchParams[], other: [] as string[] };
  server.use(
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [badminton] })),
    http.get("*/api/v1/users/me/rsvps", () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get("*/api/v1/activities", ({ request }) => {
      calls.lists.push(new URL(request.url).searchParams);
      return HttpResponse.json({ items, next_cursor: null });
    }),
    // Anything else (recommendations, events) is recorded: search sends none of it.
    http.all("*/api/v1/recommendations*", ({ request }) => {
      calls.other.push(request.url);
      return HttpResponse.json({});
    }),
  );
  return calls;
}

function renderPage(url = "/search") {
  const router = createMemoryRouter([{ path: "/search", element: <SearchRoute /> }], {
    initialEntries: [url],
  });
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, profile);
  const view = renderWithProviders(<RouterProvider router={router} />, client);
  const search = () => new URLSearchParams(router.state.location.search);
  return { ...view, search };
}

describe("SearchRoute", () => {
  afterEach(() => {
    initI18n("en");
    vi.useRealTimers();
  });

  it("shows a guide and sends nothing until a term is entered with Enter", async () => {
    const calls = backend();
    const user = userEvent.setup();
    const { search } = renderPage();
    expect(await screen.findByText("Search activity titles, then press Enter.")).toBeVisible();
    const field = screen.getByRole("searchbox", { name: "Search" });
    expect(field).toHaveAttribute("enterkeyhint", "search");
    expect(field).toHaveAttribute("maxlength", "80");

    // Typing sends nothing; Enter with spaces only stays empty.
    await user.type(field, "   ");
    await user.keyboard("{Enter}");
    await user.type(field, "doub");
    expect(search().has("q")).toBe(false);
    expect(calls.lists).toEqual([]);

    await user.clear(field);
    await user.type(field, "  doubles  {Enter}");
    expect(search().get("q")).toBe("doubles");
    expect(await screen.findByRole("link", { name: /Doubles night/ })).toBeInTheDocument();
    expect(calls.lists).toHaveLength(1);
    expect(calls.lists[0].get("q")).toBe("doubles");
    expect(calls.lists[0].get("area_id")).toBe(PJ);
    expect(calls.other).toEqual([]);
  });

  it("explains a term that is too short or too long and sends nothing", async () => {
    const calls = backend();
    const { unmount } = renderPage("/search?q=%20a%20");
    expect(await screen.findByText("Type at least 2 characters, then press Enter.")).toBeVisible();
    unmount();
    renderPage(`/search?q=${"x".repeat(81)}`);
    expect(await screen.findByText("Use 80 characters or fewer.")).toBeVisible();
    await screen.findByRole("button", { name: /^Area: / });
    expect(calls.lists).toEqual([]);
  });

  it("filters by area, days and price in the URL, keeping the term; no category", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:30:00Z"));
    const calls = backend();
    const user = userEvent.setup();
    const { search } = renderPage("/search?q=doubles&cat=badminton");
    await waitFor(() => expect(search().has("cat")).toBe(false));
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Area: Selangor · Petaling Jaya" }));
    const picker = await screen.findByRole("dialog", { name: "Choose an area" });
    await user.click(within(picker).getByRole("button", { name: "All of Selangor" }));
    await user.click(screen.getByRole("button", { name: "This weekend" }));
    await user.click(screen.getByRole("button", { name: "Free" }));
    expect(Object.fromEntries(search())).toEqual({
      q: "doubles",
      area: SELANGOR,
      from: "2026-12-19",
      to: "2026-12-20",
      price: "free",
    });
    await waitFor(() => expect(calls.lists.at(-1)?.get("price")).toBe("free"));
    const last = calls.lists.at(-1)!;
    expect(last.get("q")).toBe("doubles");
    expect(last.get("area_id")).toBe(SELANGOR);
    expect(last.get("from_at")).toBe("2026-12-18T16:00:00.000Z");
    expect(last.has("category_id")).toBe(false);
  });

  it("says when nothing matches and clears the filters but not the term", async () => {
    backend([]);
    const user = userEvent.setup();
    const { search } = renderPage("/search?q=curling&price=paid&area=all");
    expect(
      await screen.findByText("No activities match “curling” with these filters."),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(Object.fromEntries(search())).toEqual({ q: "curling" });
  });

  it("is translated into Chinese and Malay", async () => {
    backend();
    initI18n("zh-CN");
    const { unmount } = renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "搜索" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "搜索活动");
    expect(screen.getByText("输入活动标题中的文字，然后按回车。")).toBeInTheDocument();
    unmount();
    initI18n("ms");
    renderPage("/search?q=a");
    expect(await screen.findByText(/Taip sekurang-kurangnya 2 aksara/)).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "Cari aktiviti");
  });
});
