import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { teamsServer } from "../test/teams";
import { ManageActivityRoute } from "./ManageActivityRoute";

type Listener = (event: { type: string; activityId?: string }) => void;
const listeners = new Set<Listener>();
vi.mock("../features/realtime/socket", () => ({
  subscribeRealtime: (_client: unknown, _account: string, listener: Listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));
async function hear(type: string) {
  await waitFor(() => expect(listeners.size).toBe(1));
  act(() => listeners.forEach((listener) => listener({ type, activityId: "act-1" })));
}

const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const SIX = ["Mei", "Ada", "Ben", "Cho", "Dev", "Eve"];

function open({ people = SIX, search = "?tab=teams", over = {} as object } = {}) {
  const teams = teamsServer(people);
  const activity = {
    id: "act-1",
    public_slug: "Manage0012",
    organiser_id: "host",
    title: "Friday badminton",
    description: "",
    category_id: "cat-sports",
    asks_level: true,
    teams_enabled: true,
    status: "published",
    visibility: "public",
    version: 3,
    starts_at: inHours(48),
    ends_at: inHours(50),
    min_players: 6,
    max_players: 10,
    waitlist_capacity: 3,
    confirmed_count: people.length,
    level: "all_levels",
    fee_minor_units: 0,
    tags: [],
    venue: { id: "v", area_id: "pj", name: "Hall", address: "1 Jalan SS2" },
    viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: null },
    ...over,
  };
  server.use(
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/activities/Manage0012", () => HttpResponse.json(activity)),
  );
  const router = createMemoryRouter(
    [{ path: "/a/:slug/manage", element: <ManageActivityRoute /> }],
    { initialEntries: [`/a/Manage0012/manage${search}`] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, { id: "host" });
  renderWithProviders(<RouterProvider router={router} />, client);
  return { teams, activity, user: userEvent.setup() };
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
/** The names in one group: "Team 1" or "No team yet". */
const members = (title: string) =>
  within(screen.getByRole("region", { name: title }))
    .queryAllByRole("listitem")
    .map((row) => row.querySelector("p")!.textContent);
const UNCHECKED = /Something changed since you started/;

/** Opens the menu of one person and picks a team, with the keyboard alone. */
async function moveTo(user: ReturnType<typeof userEvent.setup>, name: string, team: number) {
  const menu = await button(new RegExp(`^(Move|Choose a team for) ${name}$`));
  menu.focus();
  await user.keyboard("{Enter}");
  const choice = await screen.findByRole("menuitemradio", { name: new RegExp(`^Team ${team} `) });
  while (document.activeElement !== choice) await user.keyboard("{ArrowDown}");
  await user.keyboard("{Enter}");
}

describe("the Teams tab of the manage page", () => {
  beforeEach(() => {
    document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
  });
  afterEach(() => {
    listeners.clear();
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it.each([
    ["teams are off", { teams_enabled: false }],
    ["it is a draft", { status: "draft" }],
    ["it was cancelled", { status: "cancelled", cancellation_reason: "Rain" }],
  ])("is not there when %s", async (_, over) => {
    const { teams } = open({ over });
    await screen.findByRole("tab", { name: "RSVPs" });
    expect(screen.queryByRole("tab", { name: "Teams" })).not.toBeInTheDocument();
    expect(teams.reads).toBe(0);
  });

  it("suggests teams and confirms them with the token of that suggestion", async () => {
    const { teams, user } = open();
    teams.levels = { Ada: "beginner", Eve: "advanced" };
    await screen.findByRole("region", { name: "No team yet" });
    expect(members("No team yet")).toEqual(SIX);
    expect(screen.queryByRole("button", { name: /^Move|Confirm/ })).not.toBeInTheDocument();

    const token = teams.token();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    expect(teams.suggestions).toEqual([2]);
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben"]);
    expect(members("Team 2")).toEqual(["Cho", "Dev", "Eve"]);
    expect(screen.queryByRole("region", { name: "No team yet" })).not.toBeInTheDocument();
    // The host sees levels beside the names, also of people on a later page of the roster.
    const row = (name: string) => screen.getByText(name).closest("li")!;
    expect(row("Ada")).toHaveTextContent("Level: Beginner");
    expect(row("Eve")).toHaveTextContent("Level: Advanced");
    expect(row("Ben")).toHaveTextContent("Level: Not set");
    expect(row("Mei")).toHaveTextContent("Host");
    expect(row("Mei")).not.toHaveTextContent("Level");

    await user.click(await button("Confirm teams"));
    expect(await screen.findByText("Members see these teams.")).toBeInTheDocument();
    expect(teams.confirms).toEqual([
      {
        version: 0,
        roster_token: token,
        teams: [
          ["r-Mei", "r-Ada", "r-Ben"],
          ["r-Cho", "r-Dev", "r-Eve"],
        ],
      },
    ]);
    expect(screen.getByRole("heading", { name: "Teams" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Confirm teams" })).not.toBeInTheDocument();
    // Its own chat notice arrives: nothing has changed behind the host's back.
    await hear("chat.message_created");
    await waitFor(() => expect(teams.reads).toBe(2));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("never sends a newer token with an older suggestion until the host has looked", async () => {
    const { teams, user } = open();
    await screen.findByRole("region", { name: "No team yet" });
    const old = teams.token();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    await moveTo(user, "Ada", 2);

    teams.leave("Ben");
    teams.join("Fay");
    await hear("rsvp.updated");
    expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
    // What the host made is kept; only who left is gone and who came has no team.
    expect(members("Team 1")).toEqual(["Mei"]);
    expect(members("Team 2")).toEqual(["Cho", "Dev", "Eve", "Ada"]);
    expect(members("No team yet")).toEqual(["Fay"]);
    expect(await button("Confirm teams")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Confirm teams" })).toHaveAccessibleDescription(
      "Check the changes at the top first.",
    );
    await moveTo(user, "Fay", 1);
    expect(screen.getByRole("button", { name: "Confirm teams" })).toBeDisabled();
    expect(teams.confirms).toEqual([]);

    await user.click(await button("I have checked the teams"));
    expect(screen.getByRole("heading", { name: "Teams" })).toHaveFocus();
    await user.click(await button("Confirm teams"));
    await screen.findByText("Members see these teams.");
    expect(teams.token()).not.toBe(old);
    expect(teams.confirms).toEqual([
      {
        version: 0,
        roster_token: teams.token(),
        teams: [
          ["r-Mei", "r-Fay"],
          ["r-Cho", "r-Dev", "r-Eve", "r-Ada"],
        ],
      },
    ]);
  });

  it("notices somebody who left and came back, whose id stays the same", async () => {
    const { teams, user } = open();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    const old = teams.token();
    teams.leave("Ada");
    teams.join("Ada");
    // The live connection missed it: only the server's answer tells.
    await user.click(await button("Confirm teams"));
    expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
    expect(teams.confirms.map(({ roster_token }) => roster_token)).toEqual([old]);
    expect(teams.saved).toBeNull();
    // One explanation, not two.
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await user.click(await button("I have checked the teams"));
    await user.click(await button("Confirm teams"));
    await screen.findByText("Members see these teams.");
  });

  it("sends the token of the suggestion also when the page reads a newer one meanwhile", async () => {
    const { teams, user } = open();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    const own = teams.token();
    // The request needs a new cookie first. Before that is here, somebody joins and the page knows.
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    server.use(
      http.get("*/api/v1/auth/csrf", async () => {
        teams.join("Fay");
        await hear("rsvp.updated");
        await waitFor(() => expect(members("No team yet")).toEqual(["Fay"]));
        document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await user.click(await button("Confirm teams"));
    expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
    expect(teams.confirms.map(({ roster_token }) => roster_token)).toEqual([own]);
    expect(teams.saved).toBeNull();
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben"]);
  });

  it("keeps the token of a suggestion that is already old when it arrives", async () => {
    const { teams, user } = open();
    await screen.findByRole("region", { name: "No team yet" });
    // Somebody joined unseen, so the suggestion knows more than the page; then one more joins.
    teams.join("Fay");
    teams.suggestion = [
      ["Mei", "Ada", "Ben", "Fay"],
      ["Cho", "Dev", "Eve"],
    ];
    teams.afterSuggestion = () => teams.join("Gus");
    await user.click(await button("Suggest teams"));
    expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben", "Fay"]);
    expect(members("No team yet")).toEqual(["Gus"]);
    expect(await button("Confirm teams")).toBeDisabled();
  });

  it("does not ask to check a suggestion that only knew more than the page", async () => {
    const { teams, user } = open();
    await screen.findByRole("region", { name: "No team yet" });
    teams.join("Fay");
    teams.suggestion = [
      ["Mei", "Ada", "Ben", "Fay"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben", "Fay"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await button("Confirm teams")).toBeEnabled();
  });

  it("makes teams by hand with the keyboard, and says where everybody went", async () => {
    const { teams, user } = open({ people: ["Mei", "Ada", "Ben", "Cho"] });
    await user.click(await button("Start with empty teams"));
    expect(screen.getByRole("status")).toHaveTextContent("Empty teams: 2");
    const confirm = await button("Confirm teams");
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAccessibleDescription("Put everyone in a team first.");

    await moveTo(user, "Mei", 1);
    expect(screen.getByRole("status")).toHaveTextContent("Mei is now in team 1.");
    // The next person without a team, so placing goes on without searching.
    expect(await button("Choose a team for Ada")).toHaveFocus();
    await moveTo(user, "Ada", 1);
    await moveTo(user, "Ben", 1);
    await moveTo(user, "Cho", 1);
    // The last one: the focus stays with them.
    expect(await button("Move Cho")).toHaveFocus();
    expect(confirm).toHaveAccessibleDescription("Every team needs at least one person.");
    await moveTo(user, "Cho", 2);
    expect(await button("Move Cho")).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Cho is now in team 2.");
    // Uneven teams are the host's choice.
    await user.click(await button("Confirm teams"));
    await screen.findByText("Members see these teams.");
    expect(teams.confirms[0].teams).toEqual([["r-Mei", "r-Ada", "r-Ben"], ["r-Cho"]]);
    expect(teams.suggestions).toEqual([]);
  });

  it("shows who changed teams after a shuffle, and brings the previous teams back", async () => {
    const { teams, user } = open();
    teams.save([
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ]);
    await screen.findByText("Members see these teams.");
    // The same teams in another order, with Ada and Eve swapped.
    teams.suggestion = [
      ["Dev", "Ada", "Cho"],
      ["Eve", "Ben", "Mei"],
    ];
    await user.click(await button("Shuffle again"));
    expect(
      await screen.findByText("Changed teams: 2", { selector: "p:not(.sr-only)" }),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Changed teams: 2");
    const row = (name: string) => screen.getByText(name).closest("li")!;
    expect(row("Ada")).toHaveTextContent("Was in team 1");
    expect(row("Eve")).toHaveTextContent("Was in team 2");
    expect(row("Mei")).not.toHaveTextContent("Was in");
    expect(members("Team 1")).toEqual(["Eve", "Ben", "Mei"]);

    await user.click(await button("Bring back the previous teams"));
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben"]);
    expect(screen.getByRole("status")).toHaveTextContent("The previous teams are back.");
    expect(screen.getByRole("heading", { name: "Teams" })).toHaveFocus();
    expect(screen.getByText("Members see these teams.")).toBeInTheDocument();
    expect(teams.confirms).toEqual([]);
  });

  it("places somebody new in the confirmed teams without a new suggestion", async () => {
    const { teams, user } = open();
    teams.save([
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ]);
    teams.join("Fay");
    await screen.findByRole("region", { name: "No team yet" });
    expect(members("No team yet")).toEqual(["Fay"]);
    await moveTo(user, "Fay", 2);
    await user.click(await button("Confirm teams"));
    await waitFor(() => expect(teams.saved?.version).toBe(2));
    expect(teams.confirms[0]).toMatchObject({ version: 1, roster_token: teams.token() });
  });

  it("does not overwrite teams confirmed on another device unseen", async () => {
    const { teams, user } = open();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    teams.save([
      ["Mei", "Cho"],
      ["Ada", "Ben", "Dev", "Eve"],
    ]);
    await hear("chat.message_created");
    expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben"]);
    expect(await button("Confirm teams")).toBeDisabled();
  });

  it.each([
    [
      429,
      "RATE_LIMITED",
      /That was a lot of suggestions. Wait a few minutes, or make the teams by hand./,
    ],
    [
      503,
      "SERVICE_UNAVAILABLE",
      /Suggestions do not work right now. Try again later, or make the teams by hand./,
    ],
    [409, "TEAMS_TOO_FEW_PEOPLE", /There are not enough confirmed people for this many teams./],
    [409, "TEAMS_LOCKED", /Teams can no longer be changed/],
    [409, "ACTIVITY_CANCELLED", /This activity was cancelled./],
    [500, "INTERNAL", /Could not complete the request. Try again./],
  ])("explains %i %s, and the host can still make teams by hand", async (status, code, text) => {
    const { teams, user } = open({ people: ["Mei", "Ada", "Ben", "Cho"] });
    teams.refuse = { status, code };
    await user.click(await button("Suggest teams"));
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    teams.refuse = null;
    await user.click(await button("Start with empty teams"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await moveTo(user, "Mei", 1);
    await moveTo(user, "Ada", 1);
    await moveTo(user, "Ben", 2);
    await moveTo(user, "Cho", 2);
    await user.click(await button("Confirm teams"));
    await screen.findByText("Members see these teams.");
  });

  it("explains a confirmation that was refused, and keeps the teams", async () => {
    const { teams, user } = open();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    teams.refuse = { status: 503, code: "SERVICE_UNAVAILABLE" };
    await user.click(await button("Confirm teams"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not complete the request.");
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben"]);
    teams.refuse = null;
    await user.click(await button("Confirm teams"));
    await screen.findByText("Members see these teams.");
  });

  it("knows its own teams again when the answer to confirming got lost", async () => {
    const { teams, user } = open();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    teams.loseAnswer = true;
    await user.click(await button("Confirm teams"));
    expect(await screen.findByText("Members see these teams.")).toBeInTheDocument();
    expect(screen.queryByText(UNCHECKED)).not.toBeInTheDocument();
  });

  it("keeps teams that are not confirmed while another tab is open", async () => {
    const { teams, user } = open();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    await user.click(screen.getByRole("tab", { name: "RSVPs" }));
    await user.click(screen.getByRole("tab", { name: "Teams" }));
    await screen.findByRole("region", { name: "Team 1" });
    expect(members("Team 2")).toEqual(["Cho", "Dev", "Eve"]);
    expect(await button("Confirm teams")).toBeEnabled();
  });

  it("offers 2 teams up to half as many as people, and says when there are too few", async () => {
    const { teams } = open({ people: ["Mei", "Ada", "Ben", "Cho", "Dev", "Eve", "Fay"] });
    const count = await screen.findByLabelText("Number of teams");
    expect(
      within(count)
        .getAllByRole("option")
        .map(({ textContent }) => textContent),
    ).toEqual(["2", "3"]);
    for (const name of ["Cho", "Dev", "Eve", "Fay"]) teams.leave(name);
    await hear("rsvp.updated");
    expect(
      await screen.findByText("Teams need at least 4 people with a confirmed place. So far: 3."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Suggest teams" })).not.toBeInTheDocument();
  });

  it("works without the levels, and asks for none where the category has none", async () => {
    const { teams, user } = open({ over: { asks_level: false } });
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await screen.findByRole("region", { name: "Team 1" });
    expect(screen.queryByText(/Level/)).not.toBeInTheDocument();
    expect(teams.rosterReads).toBe(0);
  });

  it.each([
    [true, "Team 1"],
    [false, null],
  ])("is only for reading after the end (confirmed teams: %s)", async (saved, team) => {
    const { teams } = open({
      over: { status: "completed", starts_at: inHours(-5), ends_at: inHours(-3) },
    });
    teams.canEdit = false;
    if (saved)
      teams.save([
        ["Mei", "Ada", "Ben"],
        ["Cho", "Dev", "Eve"],
      ]);
    if (team) expect(await screen.findByRole("region", { name: team })).toBeInTheDocument();
    else expect(await screen.findByText("No teams were confirmed.")).toBeInTheDocument();
    for (const name of [/Move/, /Shuffle|Suggest/, /Confirm/])
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });
});
