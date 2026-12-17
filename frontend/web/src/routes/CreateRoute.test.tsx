import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "../app/providers";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { sessionKeys } from "../features/auth/api";
import { EMPTY_VALUES, writeDraft } from "../features/create/draft";
import { CreateRoute } from "./CreateRoute";

const CSRF = "test-csrf-token";
const profile = {
  id: "fixture-host",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada",
  bio: null,
  home_area_id: "area-pj",
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};
const categories = [
  {
    id: "cat-badminton",
    code: "badminton",
    name: "Badminton",
    icon: "feather",
    cover_color_key: "sage",
    is_team_based: false,
    is_outdoor: false,
    sort_order: 0,
  },
];
const regions = [
  {
    id: "state-sgr",
    parent_id: null,
    level: "state",
    code: "sgr",
    name: "Selangor",
    sort_order: 0,
  },
  {
    id: "area-pj",
    parent_id: "state-sgr",
    level: "area",
    code: "pj",
    name: "Petaling Jaya",
    sort_order: 0,
  },
];
const created = { id: "act-1", version: 1, public_slug: "AbCdE12345", status: "draft" };

type Calls = { venues: unknown[]; creates: unknown[]; publishes: unknown[] };

function backend({ venues = [] as unknown[], publish = "ok" as "ok" | "overlap" } = {}): Calls {
  const calls: Calls = { venues: [], creates: [], publishes: [] };
  server.use(
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: categories })),
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/venues", () => HttpResponse.json(venues)),
    http.post("*/api/v1/venues", async ({ request }) => {
      calls.venues.push(await request.json());
      return HttpResponse.json({
        id: "venue-new",
        area_id: "area-pj",
        name: "Court",
        address: "x",
      });
    }),
    http.post("*/api/v1/activities", async ({ request }) => {
      calls.creates.push(await request.json());
      return HttpResponse.json(created, { status: 201 });
    }),
    http.post("*/api/v1/activities/act-1/publish", async ({ request }) => {
      calls.publishes.push(await request.json());
      if (publish === "overlap") {
        return HttpResponse.json(
          { error: { code: "RSVP_TIME_CONFLICT", message: "overlap" } },
          { status: 409 },
        );
      }
      return HttpResponse.json({ ...created, status: "published", version: 2 });
    }),
  );
  return calls;
}

function renderPage(me = profile) {
  const router = createMemoryRouter(
    [
      { path: "/create", element: <CreateRoute /> },
      { path: "/a/:slug", element: <h1>Activity page</h1> },
    ],
    { initialEntries: ["/create"] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, me);
  return { ...renderWithProviders(<RouterProvider router={router} />, client), router };
}

async function fill() {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Activity name"), "Friday doubles");
  await user.selectOptions(screen.getByLabelText("Category"), "cat-badminton");
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2030-01-10" } });
  fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "20:00" } });
  fireEvent.change(screen.getByLabelText("Ends"), { target: { value: "22:00" } });
  await user.selectOptions(await screen.findByLabelText("Area"), "area-pj");
  return user;
}

describe("CreateRoute", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    localStorage.clear();
  });

  it("shows the three numbered sections and the errors of an empty form", async () => {
    backend();
    renderPage();
    const user = userEvent.setup();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Create an activity" }),
    ).toBeVisible();
    for (const name of ["Start with the idea", "A time and a place", "Spots and fee"]) {
      expect(screen.getByRole("group", { name })).toBeVisible();
    }
    await user.click(screen.getByRole("button", { name: "Review activity" }));
    const title = screen.getByLabelText("Activity name");
    await waitFor(() => expect(title).toHaveFocus());
    expect(title).toHaveAccessibleDescription("3 to 80 characters. Use 3 to 80 characters.");
    expect(screen.getByLabelText("Address")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks an unverified account to verify before publishing", async () => {
    backend();
    renderPage({ ...profile, email_verified: false });
    expect(
      await screen.findByText("Verify your email to publish an activity.", {
        selector: "[role=status]",
      }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Review activity" })).toBeDisabled();
  });

  it("reviews, creates the venue and the draft, publishes and opens the activity", async () => {
    const calls = backend();
    const { router } = renderPage();
    const user = await fill();
    await user.type(screen.getByLabelText("Venue name"), "Court One");
    await user.type(screen.getByLabelText("Address"), "1 Jalan SS2");
    await user.click(screen.getByRole("button", { name: "Review activity" }));

    const review = await screen.findByRole("dialog", { name: "Check before you publish" });
    expect(within(review).getByText("Friday doubles")).toBeVisible();
    expect(within(review).getByText("Court One, 1 Jalan SS2, Petaling Jaya")).toBeVisible();
    expect(within(review).getByText("You play and take one spot.")).toBeVisible();
    await user.click(within(review).getByRole("button", { name: "Publish activity" }));

    expect(await screen.findByRole("heading", { name: "Activity page" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/a/AbCdE12345");
    expect(calls.venues).toEqual([
      { area_id: "area-pj", name: "Court One", address: "1 Jalan SS2" },
    ]);
    expect(calls.creates[0]).toMatchObject({ title: "Friday doubles", venue_id: "venue-new" });
    expect(calls.publishes).toEqual([{ version: 1, host_plays: true }]);
    expect(localStorage.getItem("gatherx.create.fixture-host")).toBeNull();
  });

  it("reuses a suggested venue with its saved address", async () => {
    const calls = backend({
      venues: [{ id: "venue-mine", area_id: "area-pj", name: "Court One", address: "1 Jalan SS2" }],
    });
    renderPage();
    const user = await fill();
    await waitFor(() => expect(document.querySelector("#create-venues option")).not.toBeNull());
    await user.type(screen.getByLabelText("Venue name"), "court one");
    const address = screen.getByLabelText("Address");
    expect(address).toHaveValue("1 Jalan SS2");
    expect(address).toHaveAttribute("readonly");
    expect(screen.getByText("Using your saved venue and its address.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Review activity" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.publishes).toHaveLength(1));
    expect(calls.venues).toEqual([]);
    expect(calls.creates[0]).toMatchObject({ venue_id: "venue-mine" });
  });

  it("returns to the form with the error on I will play when the host seat overlaps", async () => {
    const calls = backend({ publish: "overlap" });
    renderPage();
    const user = await fill();
    await user.type(screen.getByLabelText("Venue name"), "Court One");
    await user.type(screen.getByLabelText("Address"), "1 Jalan SS2");
    await user.click(screen.getByRole("button", { name: "Review activity" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));

    const play = await screen.findByRole("checkbox", { name: "I will play (takes one spot)" });
    await waitFor(() => expect(play).toHaveFocus());
    expect(play).toHaveAccessibleDescription(/You already have a booking at this time/);
    // The draft now exists on the server: its fields are locked, the seat choice is not.
    expect(screen.getByLabelText("Activity name")).toBeDisabled();
    expect(play).toBeEnabled();
    expect(screen.getByText(/This draft is saved on GatherX/)).toBeVisible();
    await user.click(play);
    await user.click(screen.getByRole("button", { name: "Review activity" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.publishes).toHaveLength(2));
    expect(calls.publishes[1]).toEqual({ version: 1, host_plays: false });
    expect(calls.creates).toHaveLength(1);
  });

  it("keeps the draft on the device and starts over on request", async () => {
    backend();
    writeDraft("fixture-host", { values: { ...EMPTY_VALUES, title: "Saved title" } });
    renderPage();
    const user = userEvent.setup();
    const title = await screen.findByLabelText("Activity name");
    expect(title).toHaveValue("Saved title");
    await user.type(title, "!");
    await waitFor(() =>
      expect(localStorage.getItem("gatherx.create.fixture-host")).toContain("Saved title!"),
    );
    await user.click(screen.getByRole("button", { name: "Start a new draft" }));
    expect(title).toHaveValue("");
  });
});
