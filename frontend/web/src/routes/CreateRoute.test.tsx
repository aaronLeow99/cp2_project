import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { sessionKeys } from "../features/auth/api";
import { EMPTY_VALUES, writeDraft } from "../features/create/draft";
import { toLocalInput } from "../lib/time";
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
  interests: [],
  home_point: null,
  consents: [],
};
const categories = [
  {
    id: "cat-badminton",
    code: "sports",
    name: "Sports",
    icon: "trophy",
    asks_level: true,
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
  await user.click(screen.getByRole("radio", { name: "Pick date" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2030-01-10" } });
  fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "20:00" } });
  fireEvent.change(screen.getByLabelText("Ends"), { target: { value: "22:00" } });
  return user;
}

/** Types a new place, then its area and address. */
async function newPlace(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("combobox", { name: "Place" }), "Court One");
  await user.click(screen.getByRole("option", { name: "Use “Court One” as a new place" }));
  await user.selectOptions(screen.getByLabelText("Area"), "area-pj");
  await user.type(screen.getByLabelText("Address"), "1 Jalan SS2");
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
    await user.click(screen.getByRole("button", { name: "Publish" }));
    const title = screen.getByLabelText("Activity name");
    await waitFor(() => expect(title).toHaveFocus());
    expect(title).toHaveAccessibleDescription("3 to 80 characters. Use 3 to 80 characters.");
    expect(screen.getByRole("radiogroup", { name: "Day" })).toHaveAccessibleDescription(
      "Fill in this field.",
    );
    const place = screen.getByRole("combobox", { name: "Place" });
    expect(place).toHaveAttribute("aria-invalid", "true");
    // The area and the address are asked only once there is a new place.
    expect(screen.queryByLabelText("Address")).not.toBeInTheDocument();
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
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  });

  it("reviews, creates the venue and the draft, publishes and opens the activity", async () => {
    const calls = backend();
    const { router } = renderPage();
    const user = await fill();
    await newPlace(user);
    await user.click(screen.getByRole("button", { name: "Publish" }));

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
    // The venues of the home area are there before an area is chosen.
    const place = screen.getByRole("combobox", { name: "Place" });
    await user.type(place, "ss2");
    await user.click(await screen.findByRole("option", { name: /Court One/ }));
    expect(place).toHaveValue("Court One");
    expect(place).toHaveAccessibleDescription("1 Jalan SS2, Petaling Jaya");
    expect(screen.queryByLabelText("Address")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.publishes).toHaveLength(1));
    expect(calls.venues).toEqual([]);
    expect(calls.creates[0]).toMatchObject({ venue_id: "venue-mine" });
  });

  it("returns to the form with the error on I'm joining when the host seat overlaps", async () => {
    const calls = backend({ publish: "overlap" });
    renderPage();
    const user = await fill();
    await newPlace(user);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));

    const play = await screen.findByRole("switch", { name: "I'm joining" });
    await waitFor(() => expect(play).toHaveFocus());
    expect(play).toHaveAccessibleDescription(/You already have a booking at this time/);
    // The draft now exists on the server: its fields are locked, the seat choice is not.
    expect(screen.getByLabelText("Activity name")).toBeDisabled();
    expect(play).toBeEnabled();
    expect(screen.getByText(/This draft is saved on GatherX/)).toBeVisible();
    await user.click(play);
    await user.click(screen.getByRole("button", { name: "Publish" }));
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

  it("finds a place with the keyboard, and an area offers its own venues", async () => {
    backend({
      venues: [{ id: "venue-mine", area_id: "area-pj", name: "Court One", address: "1 Jalan SS2" }],
    });
    renderPage({ ...profile, home_area_id: "" });
    const user = userEvent.setup();
    const place = await screen.findByRole("combobox", { name: "Place" });
    await user.type(place, "peta");
    expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(2);
    await user.keyboard("{ArrowDown}");
    expect(place).toHaveAttribute(
      "aria-activedescendant",
      screen.getByRole("option", { name: /Petaling Jaya/, selected: true }).id,
    );
    await user.keyboard("{Enter}");
    expect(place).toHaveValue("");
    expect(place).toHaveFocus();
    expect(screen.getByLabelText("Area")).toHaveValue("area-pj");
    await screen.findByRole("option", { name: /Court One/ });
    await user.keyboard("{ArrowDown}{Enter}");
    expect(place).toHaveValue("Court One");
    expect(place).toHaveAttribute("aria-expanded", "false");
    // Another name is another place: the saved address does not stay behind.
    await user.type(place, "3");
    expect(screen.getByLabelText("Address")).toHaveValue("");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers today and tomorrow, and keeps the date itself in the draft", async () => {
    backend();
    renderPage();
    const user = userEvent.setup();
    const saved = () =>
      (
        JSON.parse(localStorage.getItem("gatherx.create.fixture-host") ?? "{}") as {
          values?: { date: string };
        }
      ).values?.date;
    const today = toLocalInput(new Date()).slice(0, 10);
    const tomorrow = toLocalInput(new Date(Date.now() + 86_400_000)).slice(0, 10);
    await user.click(await screen.findByRole("radio", { name: "Tomorrow" }));
    await waitFor(() => expect(saved()).toBe(tomorrow));
    await user.click(screen.getByRole("radio", { name: "Today" }));
    await waitFor(() => expect(saved()).toBe(today));
    expect(screen.queryByLabelText("Date")).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Pick date" }));
    expect(screen.getByLabelText("Date")).toHaveValue(today);
  });

  it("keeps the minimum and the waitlist places folded, and opens them for an error", async () => {
    const calls = backend();
    renderPage();
    const user = await fill();
    await newPlace(user);
    const minimum = screen.getByLabelText("Minimum to go ahead");
    const places = screen.getByLabelText("Waitlist places");
    const folded = minimum.closest("details")!;
    expect(folded.open).toBe(false);
    // A smaller group lowers the usual minimum of 8.
    const spots = screen.getByLabelText("Total spots");
    await user.clear(spots);
    await user.type(spots, "4");
    expect(minimum).toHaveValue(4);
    await user.clear(spots);
    await user.type(spots, "12");
    expect(minimum).toHaveValue(8);

    fireEvent.change(minimum, { target: { value: "20" } });
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(minimum).toHaveFocus());
    expect(folded.open).toBe(true);
    fireEvent.change(minimum, { target: { value: "6" } });

    const waitlist = screen.getByRole("switch", { name: "Waitlist" });
    expect(waitlist).toBeChecked();
    fireEvent.change(places, { target: { value: "5" } });
    await user.click(waitlist);
    expect(places).toHaveValue(0);
    await user.click(waitlist);
    expect(places).toHaveValue(5);
    await user.click(waitlist);
    await user.click(screen.getByRole("switch", { name: "I'm joining" }));
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.publishes).toEqual([{ version: 1, host_plays: false }]));
    expect(calls.creates[0]).toMatchObject({
      min_players: 6,
      max_players: 12,
      waitlist_capacity: 0,
    });
  });

  it("saves an unfinished draft on request, and says so when the device refuses", async () => {
    const calls = backend();
    renderPage();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Activity name"), "Half");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Draft saved on this device.")).toBeVisible();
    expect(localStorage.getItem("gatherx.create.fixture-host")).toContain("Half");
    expect(calls.creates).toEqual([]);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    full.mockRestore();
    expect(await screen.findByText("Could not save the draft on this device.")).toBeVisible();
  });
});
