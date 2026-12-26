import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import type { Activity } from "../../activities/api";
import { sessionKeys } from "../../auth/api";
import { ActivityEditor } from "./ActivityEditor";

const venue = {
  id: "venue-hall",
  area_id: "area-pj",
  name: "Sports Hall",
  address: "18 Jalan Sukan",
  latitude: 3.1,
  longitude: 101.6,
  location_precision: "exact",
  maps_url: null,
};
const activity = {
  id: "act-1",
  public_slug: "Manage0012",
  organiser_id: "host",
  title: "Friday badminton",
  description: "Bring a racket.",
  category_id: "cat-sports",
  status: "published",
  visibility: "public",
  version: 3,
  // Later than a new activity may start: an edit that leaves the day alone still saves.
  starts_at: "2030-01-10T12:00:00Z",
  ends_at: "2030-01-10T14:00:00Z",
  min_players: 8,
  max_players: 10,
  waitlist_capacity: 3,
  level: "all_levels",
  fee_minor_units: 1200,
  payment_note: "Pay at the door.",
  meeting_point: "Main entrance",
  tags: ["badminton"],
  venue,
} as unknown as Activity;

function backend(savedAddress = "", { asksLevel = true, base = activity } = {}) {
  const calls = { venues: [] as unknown[], patches: [] as Record<string, unknown>[] };
  let current = base;
  server.use(
    http.get("*/api/v1/categories", () =>
      HttpResponse.json({
        items: [
          {
            id: "cat-sports",
            code: "sports",
            name: "Sports",
            icon: "x",
            sort_order: 0,
            asks_level: asksLevel,
          },
        ],
      }),
    ),
    http.get("*/api/v1/regions", () =>
      HttpResponse.json({
        items: [
          { id: "state", parent_id: null, level: "state", name: "Selangor", sort_order: 0 },
          {
            id: "area-pj",
            parent_id: "state",
            level: "area",
            name: "Petaling Jaya",
            sort_order: 0,
          },
        ],
      }),
    ),
    http.get("*/api/v1/venues", () => HttpResponse.json([venue])),
    http.get("*/api/v1/activity-tags", () =>
      HttpResponse.json(
        ["badminton", "futsal"].map((code) => ({
          code,
          categories: ["sports"],
          labels: { en: code, "zh-CN": code, ms: code },
        })),
      ),
    ),
    http.post("*/api/v1/venues", async ({ request }) => {
      const sent = (await request.json()) as { name: string; address: string };
      calls.venues.push(sent);
      const conflict = Boolean(savedAddress) && sent.name === "Court One";
      return HttpResponse.json({
        id: conflict ? "venue-old" : "venue-new",
        area_id: "area-pj",
        name: sent.name,
        address: conflict ? savedAddress : sent.address,
        address_conflict: conflict,
        existing_address: conflict ? savedAddress : null,
      });
    }),
    http.patch("*/api/v1/activities/act-1", async ({ request }) => {
      const patch = (await request.json()) as Record<string, unknown>;
      calls.patches.push(patch);
      // As the server: an edit that makes teams impossible turns them off.
      if (Number(patch.max_players ?? 10) < 4) current = { ...current, teams_enabled: false };
      const moved = patch.venue_id
        ? { ...venue, id: patch.venue_id as string, name: "Court One", address: "9 Jalan Lama" }
        : current.venue;
      current = { ...current, ...patch, version: current.version + 1, venue: moved } as Activity;
      return HttpResponse.json(current);
    }),
  );
  return calls;
}

function renderEditor(shown = activity) {
  const { client } = renderWithProviders(<ActivityEditor account="host" activity={shown} />);
  client.setQueryData(sessionKeys.session, { id: "host" });
  return userEvent.setup();
}

const placeBox = () => screen.findByRole("combobox", { name: "Place" });

/** Types another place over the saved one. */
async function move(user: ReturnType<typeof userEvent.setup>) {
  const place = await placeBox();
  await user.clear(place);
  await user.type(place, "Court One");
  await user.keyboard("{Escape}");
  await user.type(screen.getByLabelText("Address"), "1 Jalan SS2");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
}

describe("ActivityEditor", () => {
  beforeEach(() => {
    document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it("asks for a new address when the name of the saved venue changes", async () => {
    const calls = backend();
    const user = renderEditor();
    const place = await placeBox();
    expect(place).toHaveAccessibleDescription("18 Jalan Sukan, Petaling Jaya");
    await user.type(place, " B");
    const address = screen.getByLabelText("Address");
    expect(address).toHaveValue("");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(address).toBeInvalid();
    expect(calls.venues).toEqual([]);
    expect(calls.patches).toEqual([]);
  });

  it("saves nothing at a saved name with another address until the host decides", async () => {
    const calls = backend("9 Jalan Lama");
    const user = renderEditor();
    await move(user);
    const question = await screen.findByRole("alert");
    expect(within(question).getByText("9 Jalan Lama")).toBeVisible();
    expect(calls.patches).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Use saved address" }));
    expect(screen.queryByText("9 Jalan Lama")).not.toBeInTheDocument();
    expect(await placeBox()).toHaveAccessibleDescription("9 Jalan Lama, Petaling Jaya");
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save).toHaveFocus();
    await user.click(save);
    await waitFor(() => expect(calls.patches).toEqual([{ version: 3, venue_id: "venue-old" }]));
    expect(calls.venues).toHaveLength(1);

    // The saved activity is the new start of the form: its address leaves with its name too.
    await waitFor(() => expect(save).toBeDisabled());
    await user.type(await placeBox(), " B");
    expect(screen.getByLabelText("Address")).toHaveValue("");
  });

  it("goes back to the place when the host wants another name", async () => {
    const calls = backend("9 Jalan Lama");
    const user = renderEditor();
    await move(user);
    await user.click(await screen.findByRole("button", { name: "Change place name" }));
    const place = await placeBox();
    expect(place).toHaveFocus();
    expect(place).toHaveAccessibleDescription(/You already have a place with this name/);
    expect(screen.getByLabelText("Address")).toHaveValue("1 Jalan SS2");
    await user.type(place, " Annex");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.patches).toEqual([{ version: 3, venue_id: "venue-new" }]));
    expect(calls.venues.at(-1)).toEqual({
      area_id: "area-pj",
      name: "Court One Annex",
      address: "1 Jalan SS2",
    });
  });

  it("changes and clears the payment note, the meeting point and the tags", async () => {
    const calls = backend();
    const user = renderEditor();
    await placeBox();
    const note = screen.getByLabelText("Payment note");
    const meeting = screen.getByLabelText("Meeting point");
    expect(note).toHaveValue("Pay at the door.");
    expect(meeting).toHaveValue("Main entrance");
    fireEvent.change(note, { target: { value: "Pay by transfer." } });
    fireEvent.change(meeting, { target: { value: "Blue tent" } });
    await user.click(await screen.findByRole("checkbox", { name: "futsal" }));
    const save = screen.getByRole("button", { name: "Save changes" });
    await user.click(save);
    await waitFor(() =>
      expect(calls.patches).toEqual([
        {
          version: 3,
          payment_note: "Pay by transfer.",
          meeting_point: "Blue tent",
          tags: ["badminton", "futsal"],
        },
      ]),
    );

    await waitFor(() => expect(save).toBeDisabled());
    fireEvent.change(note, { target: { value: " " } });
    fireEvent.change(meeting, { target: { value: "" } });
    for (const name of ["badminton", "futsal"])
      await user.click(screen.getByRole("checkbox", { name }));
    await user.click(save);
    await waitFor(() =>
      expect(calls.patches.at(-1)).toEqual({
        version: 4,
        payment_note: null,
        meeting_point: null,
        tags: [],
      }),
    );
  });

  it("sends only the price when an activity becomes free", async () => {
    const calls = backend();
    const user = renderEditor();
    await placeBox();
    await user.click(screen.getByRole("radio", { name: "Free" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.patches).toEqual([{ version: 3, fee_minor_units: 0 }]));
  });

  it("turns teams on and off, and sends only that", async () => {
    const calls = backend();
    const user = renderEditor();
    await placeBox();
    const teams = () => screen.getByRole("switch", { name: "Teams" });
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(teams()).not.toBeChecked();
    await user.click(teams());
    await user.click(save);
    await waitFor(() => expect(calls.patches).toEqual([{ version: 3, teams_enabled: true }]));
    await waitFor(() => expect(teams()).toBeEnabled());
    expect(teams()).toBeChecked();
    await user.click(teams());
    await user.click(save);
    await waitFor(() => expect(calls.patches[1]).toEqual({ version: 4, teams_enabled: false }));
  });

  it("says that fewer than 4 spots turn teams off, and takes the answer of the server", async () => {
    const on = { ...activity, min_players: 2, teams_enabled: true };
    const calls = backend("", { base: on });
    const user = renderEditor(on);
    await placeBox();
    const spots = screen.getByLabelText("Total spots");
    const off = /Saving turns them off/;
    fireEvent.change(spots, { target: { value: "4" } });
    expect(screen.getByRole("switch", { name: "Teams" })).toBeChecked();
    expect(screen.queryByText(off)).not.toBeInTheDocument();
    fireEvent.change(spots, { target: { value: "3" } });
    expect(screen.queryByRole("switch", { name: "Teams" })).not.toBeInTheDocument();
    expect(screen.getByText(off)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.patches).toEqual([{ version: 3, max_players: 3 }]));
    await waitFor(() => expect(screen.queryByText(off)).not.toBeInTheDocument());
    // Room again: teams stay off until the host turns them on.
    fireEvent.change(spots, { target: { value: "8" } });
    expect(screen.getByRole("switch", { name: "Teams" })).not.toBeChecked();
  });

  it("does not send teams that were turned on before the spots became too few", async () => {
    const base = { ...activity, min_players: 2 };
    const calls = backend("", { base });
    const user = renderEditor(base);
    await placeBox();
    await user.click(screen.getByRole("switch", { name: "Teams" }));
    fireEvent.change(screen.getByLabelText("Total spots"), { target: { value: "3" } });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.patches).toEqual([{ version: 3, max_players: 3 }]));
  });

  it("offers no teams where the category asks for no level", async () => {
    backend("", { asksLevel: false });
    renderEditor();
    await placeBox();
    expect(screen.queryByRole("switch", { name: "Teams" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Saving turns them off/)).not.toBeInTheDocument();
  });

  it("leaves the minimum alone when the number of spots changes", async () => {
    backend();
    renderEditor();
    await placeBox();
    fireEvent.change(screen.getByLabelText("Total spots"), { target: { value: "6" } });
    expect(screen.getByLabelText("Minimum to go ahead")).toHaveValue(8);
  });
});
