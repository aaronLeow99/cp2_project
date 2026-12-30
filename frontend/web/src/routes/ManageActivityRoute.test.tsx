import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { ManageActivityRoute } from "./ManageActivityRoute";

type Listener = (event: { type: string; activityId?: string }) => void;
const listeners = new Set<Listener>();
vi.mock("../features/realtime/socket", () => ({
  subscribeRealtime: (_client: unknown, _account: string, listener: Listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));
/** What the socket says, once the page listens to it. */
async function hear(type: string, activityId = "act-1") {
  await waitFor(() => expect(listeners.size).toBe(1));
  act(() => listeners.forEach((listener) => listener({ type, activityId })));
}

const WARNING = "You may be short of people on the day.";
const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const profile = {
  id: "host",
  email: "mei@example.com",
  email_verified: true,
  username: "mei",
  display_name: "Mei Tan",
  bio: null,
  home_area_id: null,
  interests: [],
  home_point: null,
  consents: [],
};

/** `world` is read on every request, so a test can change it while the page is open. */
function open(search: string, over: object = {}) {
  const asked: string[] = [];
  const world = {
    warning: "may_fall_short" as string | null,
    broken: false,
    /** The roster in pages; null for a server that cannot answer. */
    roster: [["Sam Lee"]] as string[][] | null,
    /** A save is stored at once, and its answer waits for this. */
    answer: Promise.resolve(),
  };
  let activity = {
    id: "act-1",
    public_slug: "Manage0012",
    organiser_id: "host",
    title: "Friday badminton",
    description: "",
    category_id: "cat-sports",
    status: "published",
    visibility: "public",
    version: 3,
    starts_at: inHours(5),
    ends_at: inHours(7),
    min_players: 6,
    max_players: 10,
    waitlist_capacity: 3,
    confirmed_count: 8,
    level: "all_levels",
    fee_minor_units: 0,
    payment_note: null,
    meeting_point: null,
    tags: [],
    venue: {
      id: "v",
      area_id: "pj",
      name: "Hall",
      address: "1 Jalan SS2",
      latitude: 3.1,
      longitude: 101.6,
    },
    viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: null },
    ...over,
  };
  server.use(
    http.get("*/api/v1/categories", () =>
      HttpResponse.json({
        items: [{ id: "cat-sports", code: "sports", name: "Sports", icon: "x", sort_order: 0 }],
      }),
    ),
    http.get("*/api/v1/regions", () =>
      HttpResponse.json({
        items: [
          { id: "sgr", parent_id: null, level: "state", name: "Selangor", sort_order: 0 },
          { id: "pj", parent_id: "sgr", level: "area", name: "Petaling Jaya", sort_order: 0 },
        ],
      }),
    ),
    http.get("*/api/v1/venues", () => HttpResponse.json([])),
    http.get("*/api/v1/activity-tags", () => HttpResponse.json([])),
    http.get("*/api/v1/activities/Manage0012", () => {
      asked.push("activity");
      return world.broken ? HttpResponse.error() : HttpResponse.json(activity);
    }),
    http.patch("*/api/v1/activities/act-1", async ({ request }) => {
      const patch = (await request.json()) as object;
      activity = { ...activity, ...patch, version: activity.version + 1 };
      asked.push("save");
      await world.answer;
      return HttpResponse.json(activity);
    }),
    http.get("*/api/v1/activities/act-1/risk", () => {
      asked.push("risk");
      return HttpResponse.json({ warning: world.warning });
    }),
    http.get("*/api/v1/activities/act-1/rsvps", ({ request }) => {
      asked.push("roster");
      const page = Number(new URL(request.url).searchParams.get("cursor") ?? 0);
      if (!world.roster?.[page]) return HttpResponse.json({}, { status: 503 });
      return HttpResponse.json({
        items: world.roster[page].map((display_name) => ({
          id: display_name,
          activity_id: "act-1",
          status: "confirmed",
          version: 1,
          is_organiser: false,
          is_deleted: false,
          display_name,
          level: null,
        })),
        next_cursor: page + 1 < world.roster.length ? String(page + 1) : null,
      });
    }),
    http.get("*/api/v1/activities/act-1/attendance", () =>
      HttpResponse.json({
        activity_version: 3,
        activity_status: "published",
        verification_open: true,
        verification_opens_at: activity.ends_at,
        verification_deadline: inHours(20),
        next_cursor: null,
        items: [],
      }),
    ),
  );
  const router = createMemoryRouter(
    [{ path: "/a/:slug/manage", element: <ManageActivityRoute /> }],
    {
      initialEntries: [`/a/Manage0012/manage${search}`],
    },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, profile);
  renderWithProviders(<RouterProvider router={router} />, client);
  const times = (what: string) => asked.filter((one) => one === what).length;
  return { world, times, router };
}

describe("ManageActivityRoute", () => {
  beforeEach(() => {
    document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
  });
  afterEach(() => {
    listeners.clear();
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it("shows the shortfall warning above the tabs, and opens on Edit before the start", async () => {
    open("");
    const warning = await screen.findByText(WARNING);
    const tabs = screen.getByRole("tablist");
    expect(warning.compareDocumentPosition(tabs)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole("tab", { name: "Edit" })).toHaveAttribute("aria-selected", "true");
  });

  it.each([
    ["within 24 hours of the end", "published"],
    ["later, when the activity is completed", "completed"],
  ])("opens the attendance from a reminder's link %s, without the warning", async (_, status) => {
    const { times } = open("?tab=attendance", {
      status,
      starts_at: inHours(-5),
      ends_at: inHours(-3),
    });
    expect(await screen.findByRole("tab", { name: "Attendance" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByText("No participants to verify.")).toBeInTheDocument();
    expect(times("risk")).toBe(0);
  });

  it("keeps the open tab in the address, for a refresh, a copied link and Back", async () => {
    const user = userEvent.setup();
    const { router } = open("?from=mail");
    const selected = () => screen.getByRole("tab", { selected: true }).textContent;
    await screen.findByRole("tab", { name: "Edit" });
    expect(router.state.location.search).toBe("?from=mail");

    for (const [name, tab] of [
      ["RSVPs", "roster"],
      ["Attendance", "attendance"],
      ["Gear checklist", "gear"],
      ["Invites", "invites"],
      ["Edit", "edit"],
    ]) {
      await user.click(screen.getByRole("tab", { name }));
      await waitFor(() => expect(router.state.location.search).toBe(`?from=mail&tab=${tab}`));
      await waitFor(() => expect(selected()).toBe(name));
      // In place: Back leaves the page instead of going through the tabs.
      expect(router.state.historyAction).toBe("REPLACE");
    }
    // A link to another tab of the page that is open.
    await act(() => router.navigate("/a/Manage0012/manage?tab=roster"));
    expect(selected()).toBe("RSVPs");
  });

  it.each(["edit", "roster", "attendance", "gear", "invites"])(
    "opens on the %s tab from the address",
    async (tab) => {
      open(`?tab=${tab}`);
      const shown = await screen.findByRole("tab", { selected: true });
      expect(shown.id).toMatch(new RegExp(`-${tab}$`));
    },
  );

  it.each([
    ["is not one", "?tab=stats", {}, "Edit"],
    ["is off", "?tab=teams", {}, "Edit"],
    ["is over", "?tab=edit", { starts_at: inHours(-1), ends_at: inHours(1) }, "Attendance"],
  ])("opens on the usual tab when the one in the address %s", async (_, search, over, name) => {
    open(search, over);
    expect(await screen.findByRole("tab", { selected: true })).toHaveTextContent(name);
  });

  it("asks again about too few people when somebody joins or leaves, and keeps the edit", async () => {
    const { world, times } = open("");
    await screen.findByText(WARNING);
    const user = userEvent.setup();
    const title = await screen.findByLabelText("Activity name");
    await user.type(title, " doubles");

    world.warning = null;
    await hear("rsvp.updated");
    await waitFor(() => expect(screen.queryByText(WARNING)).not.toBeInTheDocument());
    world.warning = "may_fall_short";
    await hear("rsvp.updated");
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    expect(times("risk")).toBe(3);
    expect(times("activity")).toBe(3);

    // Not about who is coming here.
    await hear("rsvp.updated", "act-2");
    await hear("chat.message_created");
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(times("risk")).toBe(3);
    expect(title).toHaveValue("Friday badminton doubles");
  });

  it("shows who joined and who left at once in the roster", async () => {
    const user = userEvent.setup();
    const { world, times } = open("");
    await user.click(await screen.findByRole("tab", { name: "RSVPs" }));
    await screen.findByText("Sam Lee");

    world.roster = [["Sam Lee", "Priya Nair"]];
    await hear("rsvp.updated");
    expect(await screen.findByText("Priya Nair")).toBeInTheDocument();
    world.roster = [["Priya Nair"]];
    await hear("rsvp.updated");
    await waitFor(() => expect(screen.queryByText("Sam Lee")).not.toBeInTheDocument());
    expect(times("roster")).toBe(3);

    await hear("rsvp.updated", "act-2");
    await hear("chat.message_created");
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(times("roster")).toBe(3);
  });

  it("keeps the roster when an update or the next page cannot be loaded", async () => {
    const user = userEvent.setup();
    const { world, times } = open("");
    world.roster = [["Sam Lee"], ["Priya Nair"]];
    await user.click(await screen.findByRole("tab", { name: "RSVPs" }));
    await screen.findByText("Sam Lee");

    const pages = world.roster;
    world.roster = null;
    await hear("rsvp.updated");
    await waitFor(() => expect(times("roster")).toBe(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.getByText("Sam Lee")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not complete the request.");
    expect(screen.getByText("Sam Lee")).toBeInTheDocument();
    world.roster = pages;
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Priya Nair")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("has Cancel activity last on the page, under every tab", async () => {
    const user = userEvent.setup();
    open("");
    await screen.findByRole("tab", { name: "Edit" });
    for (const tab of screen.getAllByRole("tab")) {
      await user.click(tab);
      const cancel = screen.getByRole("button", { name: "Cancel activity" });
      const panel = screen.getByRole("tabpanel");
      expect(panel.compareDocumentPosition(cancel)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(screen.getAllByRole("button").at(-1)).toBe(cancel);
    }
  });

  it("keeps the page and the edit when an update cannot be loaded", async () => {
    const { world, times } = open("");
    const user = userEvent.setup();
    const title = await screen.findByLabelText("Activity name");
    await user.type(title, " doubles");
    world.broken = true;
    await hear("rsvp.updated");
    await waitFor(() => expect(times("activity")).toBe(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(title).toBeInTheDocument();
    expect(title).toHaveValue("Friday badminton doubles");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not call the host's own save somebody's change, and asks again after it", async () => {
    const { world, times } = open("");
    await screen.findByText(WARNING);
    const user = userEvent.setup();
    let release = () => {};
    world.answer = new Promise((resolve) => (release = resolve));
    await user.type(await screen.findByLabelText("Activity name"), " doubles");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(times("save")).toBe(1));
    // The event overtakes the answer of the save.
    await hear("activity.updated");
    expect(await screen.findByRole("heading", { name: /doubles/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    world.warning = null;
    release();
    await waitFor(() => expect(screen.queryByText(WARNING)).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
