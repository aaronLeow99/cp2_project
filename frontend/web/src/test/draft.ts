import type { Schemas } from "../lib/api";

/** The fields of the form that name the place. */
type Place = { venue: string; area_id: string; address: string };

/** What the API answers about an activity made from this request, without its id and its state. */
export function draftView({ venue_id, ...body }: Schemas["ActivityCreate"], place: Place) {
  const view = {
    ...body,
    meeting_point: body.meeting_point ?? null,
    tags: body.tags ?? [],
    teams_enabled: body.teams_enabled ?? false,
    venue: { id: venue_id, name: place.venue, area_id: place.area_id, address: place.address },
  };
  // The gear has its own request.
  delete view.gear_items;
  return view;
}
