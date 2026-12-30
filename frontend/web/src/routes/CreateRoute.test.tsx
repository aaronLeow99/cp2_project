import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { createQueryClient } from "../app/providers";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { sessionKeys } from "../features/auth/api";
import { EMPTY_VALUES, writeDraft } from "../features/create/draft";
import type { Schemas } from "../lib/api";
import { draftView } from "../test/draft";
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

const tag = (code: string, name: string, ...of: string[]) => ({
  code,
  categories: of,
  labels: { en: name, "zh-CN": `${name} zh`, ms: `${name} ms` },
});
const TAGS = [
  tag("badminton", "Badminton", "sports"),
  tag("futsal", "Futsal", "sports"),
  tag("tennis", "Tennis", "sports"),
  tag("swimming", "Swimming", "sports"),
  tag("karaoke", "Karaoke", "music-performance"),
  tag("indoors", "Indoors", "sports", "music-performance"),
  tag("outdoors", "Outdoors", "sports", "music-performance"),
];

type Calls = { venues: unknown[]; creates: unknown[]; publishes: unknown[]; searches: string[] };

const SAVED = { id: "venue-mine", area_id: "area-pj", name: "Court One", address: "1 Jalan SS2" };

function backend({
  venues = [] as unknown[],
  publish = "ok" as "ok" | "overlap",
  /** The address "Court One" is already saved with. */
  savedAddress = "",
} = {}): Calls {
  const calls: Calls = { venues: [], creates: [], publishes: [], searches: [] };
  server.use(
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: categories })),
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/venues", ({ request }) => {
      calls.searches.push(new URL(request.url).search);
      return HttpResponse.json(venues);
    }),
    http.get("*/api/v1/activity-tags", () => HttpResponse.json(TAGS)),
    http.post("*/api/v1/venues", async ({ request }) => {
      const sent = (await request.json()) as { name: string; address: string };
      calls.venues.push(sent);
      const conflict = Boolean(savedAddress) && sent.name === "Court One";
      return HttpResponse.json({
        id: conflict ? "venue-mine" : "venue-new",
        area_id: "area-pj",
        name: sent.name,
        address: conflict ? savedAddress : sent.address,
        address_conflict: conflict,
        existing_address: conflict ? savedAddress : null,
      });
    }),
    http.post("*/api/v1/activities", async ({ request }) => {
      calls.creates.push(await request.json());
      return HttpResponse.json(created, { status: 201 });
    }),
    http.get("*/api/v1/activities/act-1", () => {
      const { name, address } = (calls.venues.at(-1) ?? SAVED) as typeof SAVED;
      const place = { venue: name, area_id: "area-pj", address };
      const body = calls.creates.at(-1) as Schemas["ActivityCreate"];
      return HttpResponse.json({ ...draftView(body, place), ...created });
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

/** A day the form accepts: at most 180 days ahead. */
const DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

async function fill() {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Activity name"), "Friday doubles");
  await user.selectOptions(screen.getByLabelText("Category"), "cat-badminton");
  await user.click(screen.getByRole("radio", { name: "Pick date" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: DAY } });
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
    expect(title).toHaveAccessibleDescription("2 to 80 characters. Use 2 to 80 characters.");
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
    expect(screen.getByLabelText("Activity name")).toHaveValue("");
  });

  it("shows the category and the area of a saved draft, also when their lists come later", async () => {
    backend();
    server.use(
      http.get("*/api/v1/categories", async () => {
        await delay(50);
        return HttpResponse.json({ items: categories });
      }),
      http.get("*/api/v1/regions", async () => {
        await delay(100);
        return HttpResponse.json({ items: regions });
      }),
    );
    const values = {
      ...EMPTY_VALUES,
      category_id: "cat-badminton",
      venue: "Court One",
      area_id: "area-pj",
      address: "1 Jalan SS2",
    };
    writeDraft("fixture-host", { values });
    renderPage();
    const user = userEvent.setup();
    const category = await screen.findByLabelText("Category");
    const area = screen.getByLabelText("Area");
    expect(within(category).queryByRole("option", { name: "Sports" })).not.toBeInTheDocument();
    // Passing through a field whose list is not there yet does not empty it.
    act(() => category.focus());
    await user.tab();
    act(() => area.focus());
    await user.tab();
    await within(area).findByRole("option", { name: "Petaling Jaya" });
    expect(category).toHaveValue("cat-badminton");
    expect(area).toHaveValue("area-pj");
    // The device keeps them with the next change too.
    await user.type(screen.getByLabelText("Activity name"), "Doubles");
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem("gatherx.create.fixture-host") ?? "{}")).toMatchObject(
        { values: { ...values, title: "Doubles" } },
      ),
    );
    // Both can still be changed, and the button for a new draft empties them.
    await user.selectOptions(category, "");
    expect(category).toHaveValue("");
    await user.selectOptions(category, "cat-badminton");
    await user.click(screen.getByRole("button", { name: "Start a new draft" }));
    expect(screen.getByLabelText("Category")).toHaveValue("");
    expect(screen.queryByLabelText("Area")).not.toBeInTheDocument();
  });

  it("drops the address of a saved venue from a reloaded draft when its name changes", async () => {
    backend();
    const { id: venue_id, area_id, name: venue, address } = SAVED;
    writeDraft("fixture-host", {
      values: { ...EMPTY_VALUES, venue, venue_id, area_id, address },
    });
    renderPage();
    const user = userEvent.setup();
    const place = await screen.findByRole("combobox", { name: "Place" });
    await waitFor(() => expect(place).toHaveAccessibleDescription("1 Jalan SS2, Petaling Jaya"));
    await user.type(place, " B");
    expect(screen.getByLabelText("Address")).toHaveValue("");
    // An address the host typed belongs to the new place, so it stays with a better name.
    await user.type(screen.getByLabelText("Address"), "1 Jalan SS2");
    await user.type(place, "2");
    expect(screen.getByLabelText("Address")).toHaveValue("1 Jalan SS2");
  });

  it("stops at a saved name with another address, and publishes there only when told", async () => {
    const calls = backend({ savedAddress: "9 Jalan Lama" });
    renderPage();
    const user = await fill();
    await newPlace(user);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    const review = await screen.findByRole("dialog", { name: "Check before you publish" });
    await user.click(within(review).getByRole("button", { name: "Publish activity" }));

    const question = await within(review).findByRole("alert");
    expect(question).toHaveTextContent("You already saved “Court One” in this area");
    expect(question).toHaveTextContent("9 Jalan Lama");
    expect(within(review).queryByRole("button", { name: "Publish activity" })).toBeNull();
    expect(calls.creates).toEqual([]);

    await user.click(within(review).getByRole("button", { name: "Use saved address" }));
    expect(within(review).getByText("Court One, 9 Jalan Lama, Petaling Jaya")).toBeVisible();
    expect(calls.creates).toEqual([]);
    const publish = within(review).getByRole("button", { name: "Publish activity" });
    expect(publish).toHaveFocus();
    await user.click(publish);
    await waitFor(() => expect(calls.publishes).toHaveLength(1));
    expect(calls.creates[0]).toMatchObject({ venue_id: "venue-mine" });
    expect(calls.venues).toHaveLength(1);
  });

  it("goes back to the place for another name, and keeps the address the host typed", async () => {
    const calls = backend({ savedAddress: "9 Jalan Lama" });
    // jsdom has no layout: this only shows that the question asks to be seen as a whole.
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    renderPage();
    const user = await fill();
    await newPlace(user);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    const rename = await screen.findByRole("button", { name: "Change place name" });
    expect(scrolled.at(-1)).toContainElement(rename);
    await user.click(rename);

    const place = screen.getByRole("combobox", { name: "Place" });
    await waitFor(() => expect(place).toHaveFocus());
    expect(place).toHaveAccessibleDescription(/You already have a place with this name/);
    expect(screen.getByLabelText("Address")).toHaveValue("1 Jalan SS2");
    await user.type(place, " Annex");
    expect(place).not.toHaveAccessibleDescription(/You already have a place with this name/);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.publishes).toHaveLength(1));
    expect(calls.venues.at(-1)).toEqual({
      area_id: "area-pj",
      name: "Court One Annex",
      address: "1 Jalan SS2",
    });
    expect(calls.creates[0]).toMatchObject({ venue_id: "venue-new" });
  });

  it("keeps a minimum the host typed, also the usual one and also after a reload", async () => {
    const calls = backend();
    const first = renderPage();
    const user = await fill();
    await newPlace(user);
    const spots = (value: string) =>
      fireEvent.change(screen.getByLabelText("Total spots"), { target: { value } });
    const minimum = () => screen.getByLabelText("Minimum to go ahead");
    spots("4");
    expect(minimum()).toHaveValue(4);
    // 8 is also what the form would choose: typing it still makes it the host's own.
    spots("20");
    expect(minimum()).toHaveValue(8);
    fireEvent.change(minimum(), { target: { value: "" } });
    fireEvent.change(minimum(), { target: { value: "8" } });
    spots("6");
    expect(minimum()).toHaveValue(8);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(minimum()).toHaveFocus());
    expect(minimum()).toHaveAttribute("aria-invalid", "true");
    spots("20");
    await waitFor(() =>
      expect(localStorage.getItem("gatherx.create.fixture-host")).toContain('"max_players":20'),
    );

    first.unmount();
    renderPage();
    await screen.findByLabelText("Total spots");
    spots("6");
    expect(minimum()).toHaveValue(8);
    expect(calls.creates).toEqual([]);
  });

  it("starts the day, the place and the minimum again with a new draft", async () => {
    backend({ venues: [SAVED] });
    renderPage();
    const user = await fill();
    const today = toLocalInput(new Date()).slice(0, 10);
    // Pick date stays open for today; only a new draft closes it.
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: today } });
    await user.type(screen.getByRole("combobox", { name: "Place" }), "ss2");
    await user.click(await screen.findByRole("option", { name: /Court One/ }));
    fireEvent.change(screen.getByLabelText("Minimum to go ahead"), { target: { value: "3" } });
    await user.click(screen.getByRole("button", { name: "Start a new draft" }));

    for (const name of ["Today", "Tomorrow", "Pick date"])
      expect(screen.getByRole("radio", { name })).not.toBeChecked();
    expect(screen.queryByLabelText("Date")).not.toBeInTheDocument();
    const place = screen.getByRole("combobox", { name: "Place" });
    expect(place).toHaveValue("");
    // The address of the old draft's venue means nothing here: typed again, it is the host's own.
    await user.type(place, "Hall");
    await user.type(screen.getByLabelText("Address"), "1 Jalan SS2");
    await user.type(place, " B");
    expect(screen.getByLabelText("Address")).toHaveValue("1 Jalan SS2");
    fireEvent.change(screen.getByLabelText("Total spots"), { target: { value: "5" } });
    expect(screen.getByLabelText("Minimum to go ahead")).toHaveValue(5);
  });

  it("searches the venues of every area, and a known name can be new in another area", async () => {
    const calls = backend({
      venues: [{ ...SAVED, id: "venue-kl", area_id: "area-kl", address: "3 Jalan Raja" }, SAVED],
    });
    server.use(
      http.get("*/api/v1/regions", () =>
        HttpResponse.json({
          items: [...regions, { ...regions[1], id: "area-kl", code: "kl", name: "Cheras" }],
        }),
      ),
    );
    renderPage();
    const user = await fill();
    const place = screen.getByRole("combobox", { name: "Place" });
    await user.type(place, "Court One");
    const names = () =>
      within(screen.getByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent);
    // The home area first; the address says which one it is.
    await waitFor(() =>
      expect(names()).toEqual([
        "Court One1 Jalan SS2, Petaling Jaya",
        "Court One3 Jalan Raja, Cheras",
        "Use “Court One” as a new place",
      ]),
    );
    await waitFor(() => expect(calls.searches).toContain("?q=Court%20One"));
    expect(calls.searches.filter((search) => search.includes("area_id"))).toEqual([]);
    // One request for the words, not one for each letter.
    expect(calls.searches.filter((search) => search.includes("q="))).toHaveLength(1);
    await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: /Cheras/ }));
    expect(place).toHaveAccessibleDescription("3 Jalan Raja, Cheras");

    // Leaving the name drops the venue; the same name again brings it back, address and all.
    await user.type(place, "x");
    expect(screen.getByLabelText("Address")).toHaveValue("");
    await user.type(place, "{Backspace}");
    expect(screen.queryByLabelText("Address")).not.toBeInTheDocument();
    expect(place).toHaveAccessibleDescription("3 Jalan Raja, Cheras");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.creates[0]).toMatchObject({ venue_id: "venue-kl" }));
    expect(calls.venues).toEqual([]);
  });

  it("offers the tags of the category, five at most, and drops those that no longer fit", async () => {
    const calls = backend();
    server.use(
      http.get("*/api/v1/categories", () =>
        HttpResponse.json({
          items: [...categories, { ...categories[0], id: "cat-music", code: "music-performance" }],
        }),
      ),
    );
    renderPage();
    const user = userEvent.setup();
    const title = (await screen.findByText("Add tags", { selector: "summary" }))!;
    await user.click(title);
    expect(await screen.findByText("Choose a category first.")).toBeInTheDocument();
    await fill();
    const own = await screen.findByRole("group", { name: "Sports" });
    const any = screen.getByRole("group", { name: "For any activity" });
    expect(within(own).getAllByRole("checkbox")).toHaveLength(4);
    expect(within(any).getAllByRole("checkbox")).toHaveLength(2);
    for (const name of ["Badminton", "Futsal", "Tennis", "Indoors", "Outdoors"])
      await user.click(screen.getByRole("checkbox", { name }));
    expect(screen.getByText("5 of 5 chosen.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Swimming" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Outdoors" }));
    expect(screen.getByRole("checkbox", { name: "Swimming" })).toBeEnabled();
    expect(title).toHaveTextContent("Add tags (4)");

    await user.selectOptions(screen.getByLabelText("Category"), "cat-music");
    expect(title).toHaveTextContent("Add tags (1)");
    await user.click(await screen.findByRole("checkbox", { name: "Karaoke" }));
    expect(screen.getByRole("checkbox", { name: "Indoors" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Badminton" })).not.toBeInTheDocument();

    const meeting = screen.getByLabelText("Meeting point");
    expect(meeting).toHaveAccessibleDescription(/Only you and confirmed members see it/);
    await user.type(meeting, "Main entrance");
    await newPlace(user);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    const review = await screen.findByRole("dialog", { name: "Check before you publish" });
    expect(within(review).getByText("Indoors, Karaoke")).toBeVisible();
    expect(within(review).getByText("Main entrance")).toBeVisible();
    await user.click(within(review).getByRole("button", { name: "Publish activity" }));
    await waitFor(() =>
      expect(calls.creates[0]).toMatchObject({
        meeting_point: "Main entrance",
        tags: ["indoors", "karaoke"],
      }),
    );
  });

  /** A draft on the device with two tags of Sports, one of which also goes with Music. */
  function draftWithTags(category_id = "cat-badminton") {
    const calls = backend();
    server.use(
      http.get("*/api/v1/categories", () =>
        HttpResponse.json({
          items: [...categories, { ...categories[0], id: "cat-music", code: "music-performance" }],
        }),
      ),
    );
    writeDraft("fixture-host", {
      values: { ...EMPTY_VALUES, category_id, tags: ["badminton", "indoors"] },
    });
    return calls;
  }
  const tagsTitle = () => screen.findByText(/^Add tags/, { selector: "summary" });

  it("keeps every tag while the tags still load, then drops those that do not fit", async () => {
    draftWithTags();
    let release = () => {};
    const loaded = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get("*/api/v1/activity-tags", async () => {
        await loaded;
        return HttpResponse.json(TAGS);
      }),
    );
    renderPage();
    const user = userEvent.setup();
    const title = await tagsTitle();
    await screen.findByRole("option", { name: "Music & Performance" });
    await user.selectOptions(screen.getByLabelText("Category"), "cat-music");
    expect(title).toHaveTextContent("Add tags (2)");
    release();
    await waitFor(() => expect(title).toHaveTextContent("Add tags (1)"));
    await user.click(title);
    expect(await screen.findByRole("checkbox", { name: "Indoors" })).toBeChecked();
  });

  it("keeps every tag when the tags cannot be loaded, and publishes only those that fit", async () => {
    const calls = draftWithTags();
    server.use(http.get("*/api/v1/activity-tags", () => HttpResponse.error(), { once: true }));
    renderPage();
    const title = await tagsTitle();
    await screen.findByRole("option", { name: "Music & Performance" });
    const user = await fill();
    await user.click(title);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the tags.");
    await user.selectOptions(screen.getByLabelText("Category"), "cat-music");
    expect(title).toHaveTextContent("Add tags (2)");
    await newPlace(user);
    // The review needs the names of the tags, so it loads them again.
    await user.click(screen.getByRole("button", { name: "Publish" }));
    const review = await screen.findByRole("dialog", { name: "Check before you publish" });
    expect(await within(review).findByText("Indoors")).toBeVisible();
    await user.click(within(review).getByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.creates[0]).toMatchObject({ tags: ["indoors"] }));
  });

  it("drops the tags that do not fit from a draft that was left before they loaded", async () => {
    draftWithTags("cat-music");
    renderPage();
    const title = await tagsTitle();
    await waitFor(() => expect(title).toHaveTextContent("Add tags (1)"));
  });

  it("says when the tags cannot be loaded, and loads them again on Retry", async () => {
    backend();
    server.use(http.get("*/api/v1/activity-tags", () => HttpResponse.error(), { once: true }));
    renderPage();
    const user = await fill();
    await user.click(screen.getByText("Add tags", { selector: "summary" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the tags.");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("checkbox", { name: "Badminton" })).toBeEnabled();
  });

  it("says why when too many places were added in an hour, and keeps the form", async () => {
    const calls = backend();
    server.use(
      http.post("*/api/v1/venues", () =>
        HttpResponse.json({ error: { code: "RATE_LIMITED", message: "x" } }, { status: 429 }),
      ),
    );
    renderPage();
    const user = await fill();
    await newPlace(user);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You added too many new places in the last hour. Try again later, or pick a saved place.",
    );
    await user.click(screen.getByRole("button", { name: "Back to editing" }));
    expect(screen.getByLabelText("Activity name")).toBeEnabled();
    expect(calls.creates).toEqual([]);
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

  it("offers teams only with a level and at least 4 spots, and sends them only then", async () => {
    const calls = backend();
    server.use(
      http.get("*/api/v1/categories", () =>
        HttpResponse.json({
          items: [
            ...categories,
            { ...categories[0], id: "cat-food", code: "food-drink", asks_level: false },
          ],
        }),
      ),
    );
    renderPage();
    const teams = () => screen.queryByRole("switch", { name: "Teams" });
    await screen.findByLabelText("Activity name");
    // No category yet.
    expect(teams()).not.toBeInTheDocument();
    const user = await fill();
    await newPlace(user);
    expect(teams()).not.toBeChecked();
    await user.click(teams()!);
    const spots = screen.getByLabelText("Total spots");
    fireEvent.change(spots, { target: { value: "3" } });
    expect(teams()).not.toBeInTheDocument();
    fireEvent.change(spots, { target: { value: "4" } });
    expect(teams()).toBeChecked();

    await user.selectOptions(screen.getByLabelText("Category"), "cat-food");
    expect(teams()).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Publish" }));
    let review = await screen.findByRole("dialog");
    expect(within(review).queryByText("Teams")).not.toBeInTheDocument();
    await user.click(within(review).getByRole("button", { name: "Back to editing" }));

    await user.selectOptions(screen.getByLabelText("Category"), "cat-badminton");
    await user.click(screen.getByRole("button", { name: "Publish" }));
    review = await screen.findByRole("dialog");
    expect(within(review).getByText("You can split people into teams.")).toBeInTheDocument();
    await user.click(within(review).getByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.creates).toHaveLength(1));
    expect(calls.creates[0]).toMatchObject({ teams_enabled: true, max_players: 4 });
  });

  it("does not send teams that were on before the spots became too few", async () => {
    const calls = backend();
    renderPage();
    const user = await fill();
    await newPlace(user);
    await user.click(screen.getByRole("switch", { name: "Teams" }));
    fireEvent.change(screen.getByLabelText("Total spots"), { target: { value: "3" } });
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish activity" }));
    await waitFor(() => expect(calls.creates).toHaveLength(1));
    expect(calls.creates[0]).toMatchObject({ max_players: 3 });
    expect(calls.creates[0]).not.toHaveProperty("teams_enabled");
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
