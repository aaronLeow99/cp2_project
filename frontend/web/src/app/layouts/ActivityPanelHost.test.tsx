import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ActivityCard } from "../../components/common/ActivityCard";
import { forgetPanelOnLoad, openPanel } from "../../components/common/panel-link";
import { sessionKeys } from "../../features/auth/api";
import { privateKey } from "../../features/auth/session-cache";
import { openedFrom } from "../../features/rsvp/attribution";
import type { Schemas } from "../../lib/api";
import { initI18n } from "../../lib/i18n";
import { renderWithProviders } from "../../test/render";
import { server } from "../../test/server";
import { createQueryClient } from "../providers";
import { ActivityPanelHost } from "./ActivityPanelHost";

const ADDRESS = "Jalan SS 2/24, Petaling Jaya";
const SLUG = "Ab3dE5gH7j";

type Viewer = Partial<NonNullable<Schemas["ActivityView"]["viewer"]>>;

function activity(viewer: Viewer = {}) {
  return {
    id: "fixture-activity",
    public_slug: SLUG,
    organiser_id: "fixture-host",
    organiser_name: "Mei Ling",
    organiser_hidden: false,
    visibility: "public",
    payment_note: null,
    category_id: "cat-badminton",
    title: "Doubles night, intermediate",
    description: "Shuttles provided.",
    starts_at: "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    waitlist_capacity: 4,
    fee_minor_units: 1200,
    currency: "MYR",
    level: "intermediate",
    status: "published",
    version: 1,
    cancelled_at: null,
    confirmed_count: 3,
    waitlist_count: 0,
    asks_level: false,
    viewer: { role: "visitor", actions: ["join"], join_blocked: null, rsvp: null, ...viewer },
    venue: {
      id: "fixture-venue",
      name: "SS2 hall",
      area_id: "fixture-pj",
      address: ADDRESS,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: "exact",
      maps_url: null,
    },
  } as unknown as Schemas["ActivityView"];
}

function renderList(item = activity()) {
  server.use(
    http.get("*/api/v1/regions", () =>
      HttpResponse.json({
        items: [
          { id: "fixture-pj", parent_id: null, level: "area", code: "pj", name: "Petaling Jaya" },
        ],
      }),
    ),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/activities/:reference", () => HttpResponse.json(item)),
  );
  const router = createMemoryRouter(
    [
      {
        path: "/explore",
        element: (
          <ActivityPanelHost>
            <ActivityCard activity={item} category={undefined} state={openedFrom("explore")} />
          </ActivityPanelHost>
        ),
      },
      { path: "/a/:slug", element: <h1>Full page</h1> },
    ],
    { initialEntries: ["/explore?price=paid"] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, { id: "fixture-viewer" });
  // After a visit to Calendar: its events are under the same key as the lists, in another shape.
  client.setQueryData(privateKey("fixture-viewer", "activities", "calendar", {}), [{ id: "x" }]);
  renderWithProviders(<RouterProvider router={router} />, client);
  return router;
}

async function open(item?: Schemas["ActivityView"]) {
  const router = renderList(item);
  await userEvent.click(screen.getByRole("link", { name: /Doubles night/ }));
  const panel = await screen.findByRole("dialog", { name: "Doubles night, intermediate" });
  const place = await within(panel).findByRole("region", { name: "Your place" });
  return { router, panel, place };
}

describe("the activity panel", () => {
  // Loaded on demand: compiled here first, so a full parallel run does not spend findBy's 1 s on it.
  beforeAll(() => import("../../features/activities/components/ActivityPanel"));
  afterEach(() => initI18n("en"));

  it("opens over the list with the activity's own address, and closes with one step back", async () => {
    const { router, panel } = await open();
    const { location } = router.state;
    expect(location.pathname + location.search).toBe("/explore?price=paid");
    expect(location.mask?.pathname).toBe(`/a/${SLUG}`);
    expect(location.state).toEqual({ source: "explore", panel: SLUG });
    expect(within(panel).getByText("3/8 joined")).toBeInTheDocument();
    expect(within(panel).getAllByText("RM 12 / person")).not.toHaveLength(0);

    await userEvent.click(within(panel).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(router.state.location.mask).toBeUndefined());
    expect(router.state.location.search).toBe("?price=paid");
  });

  it.each([
    ["en", "Hosted by Deleted user"],
    ["zh-CN", "主办人 已注销用户"],
    ["ms", "Dianjurkan oleh Pengguna dipadam"],
  ] as const)(
    "calls a host whose account is deleted that in %s, with no link",
    async (locale, by) => {
      initI18n(locale);
      renderList({ ...activity(), organiser_name: "Deleted user", organiser_deleted: true });
      await userEvent.click(screen.getByRole("link", { name: /Doubles night/ }));
      const panel = await screen.findByRole("dialog", { name: "Doubles night, intermediate" });
      expect(await within(panel).findByText(by)).toBeInTheDocument();
      expect(panel.querySelector('a[href^="/u/"]')).toBeNull();
    },
  );

  it("shows the host's photo, and the drawing when it cannot be loaded", async () => {
    const { panel } = await open({ ...activity(), cover_url: "/media/cover/court.webp" });
    const photo = () => panel.querySelector("img[src='/media/cover/court.webp']");
    expect(photo()).toBeInTheDocument();
    expect(panel.querySelector("[data-placeholder]")).toBeNull();
    fireEvent.error(photo()!);
    expect(photo()).toBeNull();
    await waitFor(() => expect(panel.querySelector("[data-placeholder] path")).not.toBeNull());
  });

  it("names the area only, also to someone who may see the address (INV-20)", async () => {
    const { panel } = await open(activity({ role: "member", actions: ["leave"] }));
    expect(await within(panel).findByText("Petaling Jaya")).toBeInTheDocument();
    expect(screen.queryByText(ADDRESS)).not.toBeInTheDocument();
    expect(screen.queryByText("SS2 hall")).not.toBeInTheDocument();
  });

  const rsvp = { id: "r", version: 1, queued_at: "2099-12-01T00:00:00Z", level: null };
  it.each([
    ["a visitor", {}, "Join activity"],
    ["a full activity", { actions: ["join_waitlist"] }, "Join waitlist"],
    [
      "someone with an offer",
      {
        role: "offered",
        actions: ["accept_offer", "decline_offer"],
        rsvp: { ...rsvp, status: "offered", offer_expires_at: "2099-12-18T12:00:00Z" },
      },
      "Accept spot",
    ],
    ["a member", { role: "member", actions: ["leave"] }, null],
    ["someone waiting", { role: "waitlisted", actions: ["leave"] }, null],
  ])("has at most one main action for %s", async (_, viewer, action) => {
    const { place } = await open(activity(viewer as Viewer));
    const buttons = within(place).queryAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(action ? [action] : []);
  });

  it("leads the host to Manage, and everyone to the full page", async () => {
    const { router, panel, place } = await open(activity({ role: "host", actions: ["manage"] }));
    expect(within(place).getByRole("link", { name: "Manage" })).toHaveAttribute(
      "href",
      `/a/${SLUG}/manage`,
    );
    await userEvent.click(within(panel).getByRole("link", { name: "View details" }));
    expect(await screen.findByRole("heading", { name: "Full page" })).toBeInTheDocument();
    expect(router.state.location).toMatchObject({
      pathname: `/a/${SLUG}`,
      state: { source: "explore" },
    });
    expect(router.state.location.mask).toBeUndefined();
  });
});

describe("panel-link", () => {
  it("is open only while the address is masked", () => {
    const mask = { pathname: `/a/${SLUG}`, search: "", hash: "" };
    expect(openPanel({ mask, state: { panel: SLUG } })).toBe(SLUG);
    expect(openPanel({ mask: undefined, state: { panel: SLUG } })).toBeNull();
    expect(openPanel({ mask, state: null })).toBeNull();
  });

  it("a load of the page drops the mask and keeps the rest of the history state", () => {
    window.history.replaceState(
      { usr: { source: "explore" }, key: "k", masked: { pathname: "/" } },
      "",
    );
    forgetPanelOnLoad(window.history);
    expect(window.history.state).toEqual({
      usr: { source: "explore" },
      key: "k",
      masked: undefined,
    });
    window.history.replaceState(null, "");
    forgetPanelOnLoad(window.history);
    expect(window.history.state).toBeNull();
  });
});
