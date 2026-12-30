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
const SAME = "The same teams came out again. Try once more, or move people by hand.";
/** A line on the screen, and not only read out. */
const line = (text: string) => screen.queryByText(text, { selector: "p:not(.sr-only)" });

/** The next answer waits until the test lets it go. */
function hold(teams: ReturnType<typeof open>["teams"]) {
  let release = () => {};
  teams.answer = new Promise((resolve) => (release = resolve));
  return () => release();
}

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

  it("says so when a shuffle gives the teams that members see already", async () => {
    const { teams, user } = open();
    teams.save([
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ]);
    await screen.findByText("Members see these teams.");
    // The order and the numbers of a suggestion are random.
    teams.suggestion = [
      ["Eve", "Cho", "Dev"],
      ["Ben", "Mei", "Ada"],
    ];
    await user.click(await button("Shuffle again"));
    await waitFor(() => expect(line(SAME)).toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent(SAME);
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben"]);
    // Nothing to confirm, and nothing to bring back.
    expect(screen.getByText("Members see these teams.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Confirm teams|Bring back/ }),
    ).not.toBeInTheDocument();

    teams.join("Fay");
    await hear("rsvp.updated");
    await waitFor(() => expect(members("No team yet")).toEqual(["Fay"]));
    expect(line(SAME)).not.toBeInTheDocument();
  });

  it("leaves everything else as it was when a shuffle repeats the host's teams", async () => {
    const { teams, user } = open();
    teams.save([
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ]);
    await screen.findByText("Members see these teams.");
    teams.suggestion = [
      ["Eve", "Ben", "Mei"],
      ["Dev", "Ada", "Cho"],
    ];
    await user.click(await button("Shuffle again"));
    await waitFor(() => expect(line("Changed teams: 2")).toBeInTheDocument());
    expect(line(SAME)).not.toBeInTheDocument();

    teams.suggestion = [
      ["Ada", "Cho", "Dev"],
      ["Mei", "Eve", "Ben"],
    ];
    await user.click(await button("Shuffle again"));
    await waitFor(() => expect(line(SAME)).toBeInTheDocument());
    expect(members("Team 1")).toEqual(["Eve", "Ben", "Mei"]);
    // Who changed, and the way back, are still about the confirmed teams.
    expect(line("Changed teams: 2")).toBeInTheDocument();
    expect(screen.getByText("Ada").closest("li")).toHaveTextContent("Was in team 1");

    await moveTo(user, "Mei", 2);
    expect(line(SAME)).not.toBeInTheDocument();
    await user.click(await button("Bring back the previous teams"));
    expect(members("Team 1")).toEqual(["Mei", "Ada", "Ben"]);
    expect(screen.getByText("Members see these teams.")).toBeInTheDocument();
  });

  it("says it again after each shuffle that repeats the teams, and not beside an error", async () => {
    const { teams, user } = open();
    teams.suggestion = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    await user.click(await button("Suggest teams"));
    await user.click(await button("Shuffle again"));
    await waitFor(() => expect(line(SAME)).toBeInTheDocument());

    // A screen reader reads only what changes, so the message goes away while the host waits.
    const release = hold(teams);
    await user.click(await button("Shuffle again"));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(line(SAME)).toHaveClass("invisible");
    release();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(SAME));
    expect(line(SAME)).not.toHaveClass("invisible");

    teams.refuse = { status: 429, code: "RATE_LIMITED" };
    await user.click(await button("Shuffle again"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That was a lot of suggestions.");
    expect(line(SAME)).not.toBeInTheDocument();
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
    [409, "TEAMS_LOCKED", /The teams cannot be changed now: there is a result/],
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

  describe("while another tab is open", () => {
    const leave = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole("tab", { name: "RSVPs" }));
      await waitFor(() =>
        expect(screen.queryByRole("heading", { name: "Teams" })).not.toBeInTheDocument(),
      );
    };
    const back = (user: ReturnType<typeof userEvent.setup>) =>
      user.click(screen.getByRole("tab", { name: "Teams" }));
    const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    it("keeps a suggestion that arrives", async () => {
      const { teams, user } = open();
      teams.suggestion = [
        ["Mei", "Ada"],
        ["Ben", "Cho"],
        ["Dev", "Eve"],
      ];
      const release = hold(teams);
      await user.selectOptions(await screen.findByLabelText("Number of teams"), "3");
      await user.click(await button("Suggest teams"));
      await waitFor(() => expect(teams.suggestions).toEqual([3]));
      await leave(user);
      // Back too early: the page still waits, for 3 teams, and does not ask a second time.
      await back(user);
      expect(await button("Suggest teams")).toHaveAttribute("aria-busy", "true");
      expect(screen.getByLabelText("Number of teams")).toHaveValue("3");
      await user.click(await button("Suggest teams"));
      await leave(user);

      const own = teams.token();
      release();
      await settled();
      // Somebody joins before the host looks: the suggestion is there, and has to be checked.
      teams.join("Fay");
      await hear("rsvp.updated");
      await back(user);
      expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
      expect(members("Team 3")).toEqual(["Dev", "Eve"]);
      expect(members("No team yet")).toEqual(["Fay"]);
      expect(teams.suggestions).toEqual([3]);

      await user.click(await button("I have checked the teams"));
      await moveTo(user, "Fay", 1);
      await user.click(await button("Confirm teams"));
      await screen.findByText("Members see these teams.");
      expect(teams.confirms).toHaveLength(1);
      expect(teams.confirms[0].roster_token).toBe(teams.token());
      expect(teams.confirms[0].roster_token).not.toBe(own);
    });

    it("says why there is no suggestion", async () => {
      const { teams, user } = open();
      teams.refuse = { status: 429, code: "RATE_LIMITED" };
      const release = hold(teams);
      await user.click(await button("Suggest teams"));
      await waitFor(() => expect(teams.suggestions).toHaveLength(1));
      await leave(user);
      release();
      await settled();
      await back(user);
      expect(await screen.findByRole("alert")).toHaveTextContent("That was a lot of suggestions.");
    });

    it("finishes a confirmation, and says so", async () => {
      const { teams, user } = open();
      teams.suggestion = [
        ["Mei", "Ada", "Ben"],
        ["Cho", "Dev", "Eve"],
      ];
      await user.click(await button("Suggest teams"));
      await screen.findByRole("region", { name: "Team 1" });
      const release = hold(teams);
      await user.click(await button("Confirm teams"));
      await waitFor(() => expect(teams.confirms).toHaveLength(1));
      await leave(user);
      release();
      expect(await screen.findByText("Teams confirmed.")).toBeInTheDocument();
      await back(user);
      expect(await screen.findByText("Members see these teams.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Confirm teams" })).not.toBeInTheDocument();
    });
  });

  describe("the result", () => {
    const TWO = [
      ["Mei", "Ada", "Ben"],
      ["Cho", "Dev", "Eve"],
    ];
    const THREE = [
      ["Mei", "Ada"],
      ["Ben", "Cho"],
      ["Dev", "Eve"],
    ];
    /** Confirmed teams, and by the server's clock it is time for a result. */
    const playing = (split: string[][], over: object) => {
      const page = open({ over });
      page.teams.save(split);
      page.teams.resultOpen = true;
      return page;
    };
    const during = (split = TWO) => playing(split, { starts_at: inHours(-1), ends_at: inHours(1) });
    const played = (split = TWO, over = {}) => {
      const page = playing(split, { starts_at: inHours(-3), ends_at: inHours(-1), ...over });
      page.teams.canEdit = false;
      return page;
    };
    const choice = (name: string) => screen.findByRole<HTMLInputElement>("radio", { name });
    const chosen = () =>
      screen
        .getAllByRole<HTMLInputElement>("radio")
        .filter(({ checked }) => checked)
        .map(({ value }) => value);
    const team = (number: number) => screen.getByRole("region", { name: `Team ${number}` });
    const place = (number: number) =>
      screen.findByRole<HTMLSelectElement>("combobox", { name: `Team ${number}` });
    const title = () => screen.getByRole("heading", { name: "Result" });
    const buttons = () =>
      ["Save result", "Clear result"].filter((name) => screen.queryByRole("button", { name }));

    it("of two teams is one of three choices, which the host changes and clears", async () => {
      const { teams, user } = played();
      const who = await screen.findByRole("radiogroup", { name: "Who won?" });
      expect(within(who).getAllByRole("radio")).toHaveLength(3);
      // Nothing is chosen for the host.
      expect(chosen()).toEqual([]);
      const save = await button("Save result");
      expect(save).toBeDisabled();
      expect(save).toHaveAccessibleDescription("Choose who won, or a draw.");
      expect(buttons()).toEqual(["Save result"]);

      await user.click(await choice("Team 2 won"));
      expect(save).toHaveAccessibleDescription("Members will see it beside the teams.");
      expect(teams.results).toEqual([]);
      await user.click(save);
      expect(await screen.findByText("Result saved.")).toBeInTheDocument();
      expect(teams.results).toEqual([{ version: 1, places: [2, 1] }]);
      expect(title()).toHaveFocus();
      expect(chosen()).toEqual(["second"]);
      expect(save).toBeDisabled();
      expect(save).toHaveAccessibleDescription("Members see this result.");
      expect(team(1)).toHaveTextContent("2nd place");
      expect(team(2)).toHaveTextContent("1st place");
      // After the end the teams cannot be changed, with a result or without.
      expect(screen.queryByText(/teams cannot be changed/)).not.toBeInTheDocument();

      await user.click(await choice("Draw"));
      await user.click(save);
      await waitFor(() => expect(team(1)).toHaveTextContent("Draw"));
      expect(team(2)).toHaveTextContent("Draw");
      expect(teams.results[1]).toEqual({ version: 1, places: [1, 1] });
      // Nothing on the page says what a result is used for (INV-31).
      expect(document.body).not.toHaveTextContent(/rating|strength|balance|stronger/i);

      // Clearing asks nothing: the host can enter it again.
      await user.click(await button("Clear result"));
      expect(await screen.findByText("Result cleared.")).toBeInTheDocument();
      expect(teams.results[2]).toEqual({ version: 1, places: null });
      expect(title()).toHaveFocus();
      expect(chosen()).toEqual([]);
      expect(buttons()).toEqual(["Save result"]);
      for (const number of [1, 2]) expect(team(number)).not.toHaveTextContent(/place|Draw/);
    });

    it("of three teams is a place for each, and a draw is the same place twice", async () => {
      const { teams, user } = played(THREE);
      const save = await button("Save result");
      expect(screen.queryByRole("radio")).not.toBeInTheDocument();
      expect(screen.getByRole("group", { name: "Place of each team" })).toHaveAccessibleDescription(
        "Teams that drew get the same place.",
      );
      expect(
        within(await place(1))
          .getAllByRole("option")
          .map(({ textContent }) => textContent),
      ).toEqual(["Select…", "1st place", "2nd place", "3rd place"]);
      for (const number of [1, 2, 3]) expect(await place(number)).toHaveValue("");
      expect(await place(2)).toHaveAccessibleDescription("Ben, Cho");
      await user.selectOptions(await place(1), "2nd place");
      await user.selectOptions(await place(2), "1st place");
      expect(save).toBeDisabled();
      expect(save).toHaveAccessibleDescription("Choose a place for every team.");
      await user.selectOptions(await place(3), "1st place");
      await user.click(save);
      await screen.findByText("Result saved.");
      expect(teams.results).toEqual([{ version: 1, places: [2, 1, 1] }]);
      // As the server numbers them: after two first places there is no second.
      expect(await place(1)).toHaveValue("3");
      for (const number of [2, 3]) expect(await place(number)).toHaveValue("1");
      expect(team(1)).toHaveTextContent("3rd place");
      expect(team(2)).toHaveTextContent("Shared 1st place");
      expect(team(3)).toHaveTextContent("Shared 1st place");
      expect(save).toBeDisabled();
    });

    it("needs a place for a team that everybody has left", async () => {
      const { teams, user } = open({
        over: { starts_at: inHours(-3), ends_at: inHours(-1) },
      });
      teams.save(THREE);
      teams.leave("Dev");
      teams.leave("Eve");
      Object.assign(teams, { resultOpen: true, canEdit: false });
      const empty = await place(3);
      expect(empty).toHaveAccessibleDescription("Nobody is in this team.");
      await user.selectOptions(await place(1), "1st place");
      await user.selectOptions(await place(2), "2nd place");
      expect(await button("Save result")).toBeDisabled();
      await user.selectOptions(empty, "3rd place");
      await user.click(await button("Save result"));
      await screen.findByText("Result saved.");
      expect(teams.places).toEqual([1, 2, 3]);
    });

    it("keeps the teams as they are during the activity, until it is cleared", async () => {
      const { teams, user } = during();
      await user.click(await choice("Team 1 won"));
      expect(await button("Shuffle again")).toBeInTheDocument();
      await user.click(await button("Save result"));
      await screen.findByText("Result saved.");
      const why = /The teams cannot be changed while there is a result/;
      expect(screen.getByText(why)).toBeInTheDocument();
      for (const name of [/^Move/, "Shuffle again", "Start with empty teams"])
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      expect(title()).toHaveFocus();
      expect(team(1)).toHaveTextContent("1st place");

      await user.click(await button("Clear result"));
      expect(await button("Shuffle again")).toBeInTheDocument();
      expect(screen.queryByText(why)).not.toBeInTheDocument();
      expect(title()).toHaveFocus();
      expect(teams.places).toBeNull();
    });

    it("waits while there are teams that are not confirmed", async () => {
      const { teams, user } = during();
      teams.suggestion = [
        ["Mei", "Cho", "Ben"],
        ["Ada", "Dev", "Eve"],
      ];
      teams.refuse = { status: 500, code: "INTERNAL" };
      await user.click(await choice("Draw"));
      await user.click(await button("Save result"));
      await screen.findByRole("alert");
      teams.refuse = null;
      await user.click(await button("Shuffle again"));
      await button("Confirm teams");
      expect(screen.queryByRole("heading", { name: "Result" })).not.toBeInTheDocument();
      // The teams the host picked it for are back, and so is the choice, but not the old error.
      await user.click(await button("Bring back the previous teams"));
      expect(await choice("Draw")).toBeChecked();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      // For other teams it would mean something else.
      await user.click(await button("Shuffle again"));
      await user.click(await button("Confirm teams"));
      await screen.findByRole("heading", { name: "Result" });
      expect(chosen()).toEqual([]);
      expect(teams.places).toBeNull();
    });

    it("is not asked for before teams are confirmed", async () => {
      const { teams } = open({ over: { starts_at: inHours(-1), ends_at: inHours(1) } });
      teams.resultOpen = true;
      await button("Suggest teams");
      expect(screen.queryByRole("heading", { name: "Result" })).not.toBeInTheDocument();
    });

    it("says when the teams have changed, and forgets what was picked for the others", async () => {
      const { teams, user } = during();
      await user.click(await choice("Team 1 won"));
      teams.save([
        ["Cho", "Dev", "Eve"],
        ["Mei", "Ada", "Ben"],
      ]);
      await user.click(await button("Save result"));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "This was not saved, because the teams have changed. Check them and enter the result again.",
      );
      expect(teams.results).toEqual([{ version: 1, places: [1, 2] }]);
      expect(members("Team 1")).toEqual(["Cho", "Dev", "Eve"]);
      expect(chosen()).toEqual([]);
      expect(await button("Save result")).toBeDisabled();
      await user.click(await choice("Team 2 won"));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await user.click(await button("Save result"));
      await screen.findByText("Result saved.");
      expect(teams.results[1]).toEqual({ version: 2, places: [2, 1] });
    });

    it.each([
      [409, "ACTIVITY_CANCELLED", "This activity was cancelled."],
      [503, "SERVICE_UNAVAILABLE", "Could not complete the request. Try again."],
      [500, "INTERNAL", "Could not complete the request. Try again."],
    ])("explains %i %s and keeps the choice", async (status, code, text) => {
      const { teams, user } = played();
      teams.refuse = { status, code };
      await user.click(await choice("Team 1 won"));
      await user.click(await button("Save result"));
      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(chosen()).toEqual(["first"]);
      expect(teams.places).toBeNull();
      teams.refuse = null;
      await user.click(await button("Save result"));
      await screen.findByText("Result saved.");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(teams.places).toEqual([1, 2]);
    });

    it("knows its own result again when the answer got lost", async () => {
      const { teams, user } = played(THREE);
      teams.loseAnswer = true;
      for (const [number, shown] of [
        [1, "1st place"],
        [2, "1st place"],
        [3, "2nd place"],
      ] as const)
        await user.selectOptions(await place(number), shown);
      await user.click(await button("Save result"));
      await waitFor(() => expect(team(3)).toHaveTextContent("3rd place"));
      expect(await place(3)).toHaveValue("3");
      expect(await button("Save result")).toHaveAccessibleDescription("Members see this result.");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("keeps what is picked, and finishes saving, while another tab is open", async () => {
      const { teams, user } = played();
      const away = () => user.click(screen.getByRole("tab", { name: "RSVPs" }));
      const back = () => user.click(screen.getByRole("tab", { name: "Teams" }));
      await user.click(await choice("Team 1 won"));
      await away();
      await waitFor(() => expect(screen.queryByRole("radio")).not.toBeInTheDocument());
      await back();
      expect(await choice("Team 1 won")).toBeChecked();
      let release = () => {};
      teams.answer = new Promise((resolve) => (release = resolve));
      await user.click(await button("Save result"));
      await waitFor(() => expect(teams.results).toHaveLength(1));
      expect(await button("Save result")).toHaveAttribute("aria-busy", "true");
      // A second press, or another choice, does nothing while the first is on its way.
      await user.click(await button("Save result"));
      await user.click(await choice("Draw"));
      expect(chosen()).toEqual(["first"]);
      await away();
      release();
      expect(await screen.findByText("Result saved.")).toBeInTheDocument();
      await back();
      expect(await button("Clear result")).toBeInTheDocument();
      expect(team(1)).toHaveTextContent("1st place");
      expect(teams.results).toHaveLength(1);
    });

    describe("and the time for it", () => {
      const END = Date.parse("2026-12-27T14:00:00Z");
      const at = (time: number) => new Date(time).toISOString();
      const TOO_LATE =
        "This was not saved. A result can only be entered, changed or cleared from the start of the activity until 24 hours after its end.";
      const MISSED = "No result was entered. The time for it ended on 28 Dec 2026, 22:00.";
      const FINAL = "This result is final. The time to change it ended on 28 Dec 2026, 22:00.";
      /** What the page says about the time. */
      const time = () => title().parentElement!.querySelector("[role=status]")!;
      const pass = (hours: number) => act(() => vi.advanceTimersByTimeAsync(hours * HOUR));

      beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
      });
      afterEach(() => {
        vi.useRealTimers();
      });
      const openAt = (now: number, split = TWO) => {
        vi.setSystemTime(now);
        const page = playing(split, { starts_at: at(END - 2 * HOUR), ends_at: at(END) });
        page.teams.canEdit = now < END;
        page.teams.resultOpen = now >= END - 2 * HOUR;
        return {
          ...page,
          user: userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) }),
        };
      };

      it("begins at the start, on a page that is open", async () => {
        const { teams } = openAt(END - 3 * HOUR);
        await button("Shuffle again");
        expect(screen.queryByRole("heading", { name: "Result" })).not.toBeInTheDocument();
        expect(teams.reads).toBe(1);
        teams.resultOpen = true;
        await pass(1);
        expect(await screen.findByRole("heading", { name: "Result" })).toBeInTheDocument();
        expect(teams.reads).toBe(2);
        expect(time()).toHaveTextContent(
          "You can enter, change or clear the result until 28 Dec 2026, 22:00. After that it is final.",
        );
        // Under the teams, where nothing moves that the host may be using.
        expect(
          title().compareDocumentPosition(await button("Shuffle again")) &
            Node.DOCUMENT_POSITION_PRECEDING,
        ).toBeTruthy();
      });

      it("is asked for again at the end, after the page was a little too early at the start", async () => {
        const { teams } = openAt(END - 3 * HOUR);
        await button("Shuffle again");
        // The clock of the page is fast: the server says that the activity has not started.
        await pass(1);
        await waitFor(() => expect(teams.reads).toBe(2));
        expect(screen.queryByRole("heading", { name: "Result" })).not.toBeInTheDocument();
        let answer = () => {};
        const reading = new Promise<void>((resolve) => (answer = resolve));
        Object.assign(teams, { resultOpen: true, canEdit: false, reading });
        await pass(2);
        await waitFor(() => expect(teams.reads).toBe(3));
        // The page does not say that the time is over while it is still asking.
        expect(screen.queryByRole("heading", { name: "Result" })).not.toBeInTheDocument();
        answer();
        expect(await choice("Draw")).toBeInTheDocument();
        expect(time()).toHaveTextContent(/^You can enter, change or clear the result until/);
      });

      it("goes on after the end without a jump: the same form, the choice and the focus", async () => {
        const { teams, user } = openAt(END - HOUR);
        const draw = await choice("Draw");
        await user.click(draw);
        teams.canEdit = false;
        await pass(1);
        await waitFor(() =>
          expect(screen.queryByRole("button", { name: "Shuffle again" })).not.toBeInTheDocument(),
        );
        expect(await choice("Draw")).toBe(draw);
        expect(draw).toBeChecked();
        expect(draw).toHaveFocus();
      });

      // The page still offers it; the 24 hours are over by the time the request arrives.
      it.each([
        ["a new result", null, "Team 1 won", "Save result", MISSED],
        ["another result", [1, 2], "Draw", "Save result", FINAL],
        ["clearing it", [1, 2], null, "Clear result", FINAL],
      ])("may be over when the host sends %s", async (_, places, pick, press, after) => {
        const { teams, user } = openAt(END + 23 * HOUR);
        teams.places = places;
        await screen.findByRole("heading", { name: "Result" });
        if (pick) await user.click(await choice(pick));
        teams.resultOpen = false;
        await user.click(await button(press));
        expect(await screen.findByRole("alert")).toHaveTextContent(TOO_LATE);
        expect(teams.results).toHaveLength(1);
        // Nothing to change any more, and the focus is where it says so.
        expect(screen.queryByRole("radio")).not.toBeInTheDocument();
        expect(buttons()).toEqual([]);
        expect(time()).toHaveTextContent(after);
        expect(title()).toHaveFocus();
        // What members see is what was there before.
        expect(teams.places).toEqual(places);
        if (places) expect(team(1)).toHaveTextContent("1st place");
        else expect(team(1)).not.toHaveTextContent("place");
      });

      it("ends on a page that is open, also while the host is choosing", async () => {
        const { teams, user } = openAt(END + 23 * HOUR, THREE);
        await user.selectOptions(await place(1), "1st place");
        (await place(2)).focus();
        teams.resultOpen = false;
        await pass(1);
        await waitFor(() => expect(time()).toHaveTextContent(MISSED));
        expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
        expect(buttons()).toEqual([]);
        expect(title()).toHaveFocus();
        expect(teams.results).toEqual([]);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });

      it("is long over: the result is there to read", async () => {
        const { teams } = openAt(END + 48 * HOUR);
        Object.assign(teams, { resultOpen: false, places: [2, 1] });
        expect(await screen.findByText(FINAL)).toBeInTheDocument();
        expect(team(2)).toHaveTextContent("1st place");
        expect(buttons()).toEqual([]);
        // The page takes no focus that the host did not give it.
        expect(document.body).toHaveFocus();
      });
    });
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
