// What the place search finds and what a choice does to the form, after the web's PlaceField. No React
// Native APIs: tests/mobile/create-places.test.mjs covers it.
import type { UseFormReturn } from "react-hook-form";

import type { ActivityFormValues } from "../../lib/schemas";
import type { Category, Region } from "../onboarding/api";
import type { Tag, Venue } from "./api";

export type Suggestion = { kind: "venue"; venue: Venue } | { kind: "area"; area: Region } | { kind: "new"; name: string };
type Form = Pick<UseFormReturn<ActivityFormValues>, "getValues" | "setValue">;

const MOST = 5;

/**
 * Saved places first, then areas, then the text itself as a new place. `area` is the chosen area: its
 * places come first, and only there a known name is not a new place. Before one is chosen, those of
 * the `home` area come first.
 */
export function placeSuggestions(text: string, venues: readonly Venue[], regions: readonly Region[], area: string, home = ""): Suggestion[] {
  const query = text.trim().toLowerCase();
  const has = (value: string) => value.toLowerCase().includes(query);
  const near = area || home;
  const nearFirst = (a: Venue, b: Venue) => Number(b.area_id === near) - Number(a.area_id === near);
  const byName = venues.filter(({ name }) => has(name)).sort(nearFirst);
  const byAddress = venues.filter(({ name, address }) => !has(name) && has(address)).sort(nearFirst);
  const found: Suggestion[] = [...byName, ...byAddress].slice(0, MOST).map((venue) => ({ kind: "venue", venue }));
  if (!query) return found;
  if (query.length > 1) {
    for (const item of regions.filter(({ level, name }) => level === "area" && has(name)))
      if (found.length < MOST * 2) found.push({ kind: "area", area: item });
  }
  if (!venues.some(({ area_id, name }) => area_id === area && name.toLowerCase() === query)) found.push({ kind: "new", name: text.trim() });
  return found;
}

/** Puts a saved place in the form: its own name, area and address. */
export function pickVenue(form: Form, venue: Venue): void {
  const right = { shouldDirty: true, shouldValidate: true } as const;
  form.setValue("venue_id", venue.id, right);
  form.setValue("venue", venue.name, right);
  form.setValue("area_id", venue.area_id, right);
  form.setValue("address", venue.address, right);
}

/** Leaves a saved place: its address goes with it. An address the host typed for a new place stays. */
function leaveVenue(form: Form): void {
  if (!form.getValues("venue_id")) return;
  form.setValue("venue_id", "", { shouldDirty: true });
  form.setValue("address", "", { shouldDirty: true });
}

export function nameNewPlace(form: Form, name: string): void {
  leaveVenue(form);
  form.setValue("venue", name, { shouldDirty: true, shouldValidate: true });
}

/** An area is where the place is, not the place: the name is still to come. */
export function pickArea(form: Form, areaId: string): void {
  leaveVenue(form);
  form.setValue("venue", "", { shouldDirty: true });
  form.setValue("area_id", areaId, { shouldDirty: true, shouldValidate: true });
}

/** The chosen tags that also go with `category`, a category code. */
export function fittingTags(chosen: readonly string[], catalogue: readonly Tag[], category: string): string[] {
  return chosen.filter((code) => catalogue.some((tag) => tag.code === code && tag.categories.includes(category)));
}

/**
 * Takes away the tags that do not go with the form's category. While the tag catalogue or the categories
 * are not there, loading or failed, nobody can tell which those are: every tag stays, and the form asks
 * again once they have arrived. The category an activity was saved with keeps the tags it was saved with.
 */
export function dropMisfitTags(form: Form, catalogue: readonly Tag[] | undefined, categories: readonly Category[], savedCategory?: string): void {
  const id = form.getValues("category_id");
  const category = categories.find((item) => item.id === id);
  if (!catalogue || !category || id === savedCategory) return;
  const chosen = form.getValues("tags");
  const kept = fittingTags(chosen, catalogue, category.code);
  if (kept.length < chosen.length) form.setValue("tags", kept, { shouldDirty: true });
}
