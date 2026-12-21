// The area filter of the browse lists, after the web's useAreaFilter (AreaPicker.tsx, T-W2.05). The
// choice is a region id (an area, or a state with all its areas), "all", or null for the home area.
// The app keeps the choice in screen state, so a region that no longer exists is simply dropped here
// (the web drops it from the URL).
import { ALL_AREAS } from "./explore-filters";

export type RegionLike = { id: string; name: string; level: string; parent_id: string | null; sort_order: number };

/** What the picker button shows, before translation. */
export type AreaLabel =
  | { kind: "all" }
  | { kind: "state"; name: string }
  | { kind: "area"; short: string; full: string };

export interface AreaFilter {
  /** What the activity list sends; undefined for all areas. */
  areaId: string | undefined;
  /** The choice to mark in the picker: a region id or "all". */
  selected: string;
  /** False while the regions load and the choice cannot be checked yet: send nothing until then. */
  ready: boolean;
  label: AreaLabel | null;
}

export function resolveArea(
  choice: string | null,
  regions: readonly RegionLike[] | undefined,
  loading: boolean,
  homeAreaId: string | null | undefined,
): AreaFilter {
  const byId = new Map((regions ?? []).map((region) => [region.id, region]));
  const named = choice && choice !== ALL_AREAS ? byId.get(choice) : undefined;
  const unknown = Boolean(choice && choice !== ALL_AREAS && regions && !named);
  // An unknown choice falls back to the home area at once.
  const areaId =
    choice === ALL_AREAS ? undefined : (named?.id ?? (unknown || !choice ? (homeAreaId ?? undefined) : undefined));
  const ready = !choice || choice === ALL_AREAS || !loading;

  let label: AreaLabel | null = null;
  if (!areaId) label = ready ? { kind: "all" } : null;
  else if (!regions) label = loading ? null : { kind: "all" };
  else {
    const region = byId.get(areaId);
    if (!region) label = { kind: "all" };
    else if (region.level !== "area") label = { kind: "state", name: region.name };
    else {
      const state = region.parent_id ? byId.get(region.parent_id) : undefined;
      label = { kind: "area", short: region.name, full: state ? `${state.name} · ${region.name}` : region.name };
    }
  }
  return { areaId, selected: areaId ?? ALL_AREAS, ready, label };
}

/** Regions by sort order, then name. */
export function byOrder(a: RegionLike, b: RegionLike): number {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
}
