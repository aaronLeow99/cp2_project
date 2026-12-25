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
  starts_at: "2030-01-10T12:00:00Z",
  ends_at: "2030-01-10T14:00:00Z",
  min_players: 8,
  max_players: 10,
  waitlist_capacity: 3,
  level: "all_levels",
  fee_minor_units: 0,
  payment_note: null,
  venue,
} as unknown as Activity;

function backend(savedAddress = "") {
  const calls = { venues: [] as unknown[], patches: [] as Record<string, unknown>[] };
  let current = activity;
  server.use(
    http.get("*/api/v1/categories", () =>
      HttpResponse.json({
        items: [{ id: "cat-sports", code: "sports", name: "Sports", icon: "x", sort_order: 0 }],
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
      const moved = patch.venue_id
        ? { ...venue, id: patch.venue_id as string, name: "Court One", address: "9 Jalan Lama" }
        : current.venue;
      current = { ...current, version: current.version + 1, venue: moved } as Activity;
      return HttpResponse.json(current);
    }),
  );
  return calls;
}

function renderEditor() {
  const { client } = renderWithProviders(<ActivityEditor account="host" activity={activity} />);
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

  it("leaves the minimum alone when the number of spots changes", async () => {
    backend();
    renderEditor();
    await placeBox();
    fireEvent.change(screen.getByLabelText("Total spots"), { target: { value: "6" } });
    expect(screen.getByLabelText("Minimum to go ahead")).toHaveValue(8);
  });
});
