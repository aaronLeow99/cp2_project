import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { teamsServer } from "../test/teams";
import { ActivityRoute } from "./ActivityRoute";

type Listener = (event: { type: string; activityId?: string }) => void;
const listeners = new Set<Listener>();
vi.mock("../features/realtime/socket", () => ({
  subscribeRealtime: (_client: unknown, _account: string, listener: Listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));

const PEOPLE = ["Mei", "Ada", "Ben", "Cho"];
const TWO = [
  ["Mei", "Ada"],
  ["Ben", "Cho"],
];

const slug = "Ab3dE5gH7j";

function open(role: string, over: object = {}) {
  const teams = teamsServer(PEOPLE, { host: role === "host" });
  // A level that must never reach this page.
  teams.levels = { Ada: "beginner" };
  const seat = { member: "confirmed", offered: "offered", waitlisted: "waitlisted" }[role];
  server.use(
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/activities/act-1/gear", () =>
      HttpResponse.json({ items: [], can_use: false, can_manage: false }),
    ),
    http.get("*/api/v1/users/me/rsvps", () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`*/api/v1/activities/${slug}`, () =>
      HttpResponse.json({
        id: "act-1",
        public_slug: slug,
        organiser_id: "host",
        organiser_name: "Mei",
        category_id: "cat-sports",
        asks_level: true,
        teams_enabled: true,
        title: "Doubles night",
        description: "",
        starts_at: "2099-12-19T12:00:00Z",
        ends_at: "2099-12-19T14:00:00Z",
        min_players: 4,
        max_players: 8,
        waitlist_capacity: 4,
        waitlist_count: 0,
        confirmed_count: 4,
        fee_minor_units: 0,
        currency: "MYR",
        level: "all_levels",
        status: "published",
        version: 1,
        venue: { id: "v", name: "SS2 hall", area_id: "pj", address: null, maps_url: null },
        viewer: {
          role,
          actions: role === "host" ? ["manage"] : [],
          join_blocked: null,
          rsvp: seat
            ? { id: "r-Ada", status: seat, version: 1, offer_expires_at: "2099-12-18T12:00:00Z" }
            : null,
        },
        ...over,
      }),
    ),
  );
  const router = createMemoryRouter([{ path: "/a/:slug", element: <ActivityRoute /> }], {
    initialEntries: [`/a/${slug}`],
  });
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, { id: "me" });
  renderWithProviders(<RouterProvider router={router} />, client);
  return teams;
}

const section = () => screen.findByRole("region", { name: "Teams" });
const rows = (team: string) =>
  within(screen.getByRole("region", { name: team }))
    .getAllByRole("listitem")
    .map(({ textContent }) => textContent);

describe("teams on the activity page", () => {
  afterEach(() => {
    listeners.clear();
    initI18n("en");
  });

  it.each(["member", "offered"])(
    "shows the confirmed teams to a %s, without levels",
    async (role) => {
      const teams = open(role);
      teams.save(TWO);
      await section();
      await screen.findByRole("region", { name: "Team 1" });
      expect(rows("Team 1")).toEqual(["MeiHost", "AdaYou"]);
      expect(rows("Team 2")).toEqual(["Ben", "Cho"]);
      expect(screen.queryByText(/Beginner/)).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Manage teams" })).not.toBeInTheDocument();
      // The page does not even ask who has which level.
      expect(teams.rosterReads).toBe(0);
    },
  );

  it.each([
    ["two teams", TWO, [2, 1], ["2nd place", "1st place"]],
    ["a draw of two teams", TWO, [1, 1], ["Draw", "Draw"]],
    [
      "three teams",
      [["Mei", "Ada"], ["Ben"], ["Cho"]],
      [1, 1, 3],
      ["Shared 1st place", "Shared 1st place", "3rd place"],
    ],
  ])("shows a member the result of %s beside each team", async (_, split, places, shown) => {
    const teams = open("member", { status: "completed" });
    teams.save(split);
    teams.places = places;
    await screen.findByRole("region", { name: "Team 1" });
    const cards = shown.map((_, index) =>
      screen.getByRole("region", { name: `Team ${index + 1}` }),
    );
    expect(cards.map((card) => card.querySelector("h3 + p")?.textContent)).toEqual(shown);
    // Entering it is for the host alone, on the manage page.
    expect(within(await section()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("says nothing about a result when there is none, also for an answer without the field", async () => {
    const teams = open("member", { status: "completed" });
    teams.save(TWO);
    teams.withoutResult = true;
    const card = await screen.findByRole("region", { name: "Team 1" });
    expect(card.querySelector("h3 + p")).toBeNull();
    expect(await section()).not.toHaveTextContent(/place|Draw|result/i);
  });

  it("shows teams as soon as the host confirms them", async () => {
    const teams = open("member");
    expect(
      await screen.findByText("The host has not confirmed the teams yet."),
    ).toBeInTheDocument();
    teams.save(TWO);
    await waitFor(() => expect(listeners.size).toBe(1));
    act(() =>
      listeners.forEach((listener) =>
        listener({ type: "chat.message_created", activityId: "act-1" }),
      ),
    );
    expect(await screen.findByRole("region", { name: "Team 2" })).toBeInTheDocument();
  });

  it("tells the host who still needs a team, with the way to the Teams tab", async () => {
    const teams = open("host");
    teams.save(TWO);
    teams.join("Dev");
    const link = await screen.findByRole("link", { name: "Manage teams" });
    expect(link).toHaveAttribute("href", "/a/Ab3dE5gH7j/manage?tab=teams");
    expect(await screen.findByText("People without a team: 1")).toBeInTheDocument();
    expect(rows("Team 1")).toEqual(["MeiHostYou", "Ada"]);
  });

  it("tells the host that nobody sees teams before they confirm", async () => {
    open("host");
    expect(
      await screen.findByText("Members see the teams after you confirm them."),
    ).toBeInTheDocument();
  });

  it("names a deleted person in the viewer's language", async () => {
    initI18n("zh-CN");
    const teams = open("member", { status: "completed" });
    teams.save(TWO);
    teams.deleted.add("Ben");
    expect(await screen.findByRole("region", { name: "第 2 队" })).toHaveTextContent("已注销用户");
    expect(screen.queryByText("Deleted user")).not.toBeInTheDocument();
  });

  it.each([
    ["a visitor", "visitor", {}],
    ["somebody on the waitlist", "waitlisted", {}],
    ["a member while teams are off", "member", { teams_enabled: false }],
    ["a member after a cancellation", "member", { status: "cancelled" }],
  ])("shows nothing to %s, and does not ask", async (_, role, over) => {
    const teams = open(role, over);
    await screen.findByRole("heading", { level: 1, name: "Doubles night" });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("region", { name: "Teams" })).not.toBeInTheDocument();
    expect(teams.reads).toBe(0);
  });

  it.each([
    ["the server says no", true, {}],
    ["it ended without teams", false, { status: "completed" }],
  ])("goes away when %s", async (_, denied, over) => {
    const teams = open("offered", over);
    teams.denied = denied;
    await screen.findByRole("heading", { level: 1, name: "Doubles night" });
    await waitFor(() => expect(teams.reads).toBe(1));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Teams" })).not.toBeInTheDocument(),
    );
  });

  it("says when the teams cannot be loaded, with another try", async () => {
    open("member");
    server.use(
      http.get("*/api/v1/activities/act-1/teams", () => HttpResponse.json({}, { status: 503 }), {
        once: true,
      }),
    );
    expect(within(await section()).getByRole("status")).toBeInTheDocument();
    expect(await screen.findByText("Could not load the teams.")).toBeInTheDocument();
    screen.getByRole("button", { name: "Retry" }).click();
    expect(
      await screen.findByText("The host has not confirmed the teams yet."),
    ).toBeInTheDocument();
  });
});
