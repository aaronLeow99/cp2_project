// "Host again" (A1.07): a past activity as the start of a new draft, after the web's CreateRoute. No
// date, no guests: the host fills those in (ui-spec 9). tests/mobile/history.test.mjs covers it.
import type { ActivityFormValues } from "../../lib/schemas";
import type { Activity } from "../../lib/models";
import type { Venue } from "./api";
import { EMPTY_VALUES } from "./draft";

/** `categoryActive`: the category can still be chosen. `venue`: the host's own saved place, if it still exists. */
export function templateValues(
  activity: Pick<Activity, "title" | "description" | "category_id" | "visibility">,
  categoryActive: boolean,
  venue: Venue | undefined,
): ActivityFormValues {
  return {
    ...EMPTY_VALUES,
    title: activity.title,
    description: activity.description ?? "",
    category_id: categoryActive ? activity.category_id : "",
    visibility: activity.visibility,
    ...(venue ? { area_id: venue.area_id, venue_id: venue.id, venue: venue.name, address: venue.address } : {}),
  };
}
