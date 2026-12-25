import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { ManageActivityRoute } from "./ManageActivityRoute";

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

function open(search: string, over: object = {}) {
  const asked: string[] = [];
  const activity = {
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
    venue: { id: "v", area_id: "pj", name: "Hall", address: "", latitude: 3.1, longitude: 101.6 },
    viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: null },
    ...over,
  };
  server.use(
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/venues", () => HttpResponse.json([])),
    http.get("*/api/v1/activity-tags", () => HttpResponse.json([])),
    http.get("*/api/v1/activities/Manage0012", () => HttpResponse.json(activity)),
    http.get("*/api/v1/activities/act-1/risk", () => {
      asked.push("risk");
      return HttpResponse.json({ warning: "may_fall_short" });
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
  return asked;
}

describe("ManageActivityRoute", () => {
  it("shows the shortfall warning above the tabs, and opens on Edit before the start", async () => {
    open("");
    const warning = await screen.findByText("You may be short of people on the day.");
    const tabs = screen.getByRole("tablist");
    expect(warning.compareDocumentPosition(tabs)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole("tab", { name: "Edit" })).toHaveAttribute("aria-selected", "true");
  });

  it.each([
    ["within 24 hours of the end", "published"],
    ["later, when the activity is completed", "completed"],
  ])("opens the attendance from a reminder's link %s, without the warning", async (_, status) => {
    const asked = open("?tab=attendance", { status, starts_at: inHours(-5), ends_at: inHours(-3) });
    expect(await screen.findByRole("tab", { name: "Attendance" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByText("No participants to verify.")).toBeInTheDocument();
    expect(asked).toEqual([]);
  });
});
