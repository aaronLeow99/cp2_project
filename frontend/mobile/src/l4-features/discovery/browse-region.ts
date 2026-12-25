// The browse region of Home and Explore (ADR 0027), after the web's useBrowseRegion and
// BrowseRegionPicker. Each user has one, kept by the server in the settings: an area, a state with
// all its areas, or null for all of Malaysia. The server applies it to the lists; this is only what
// the App says and offers. No React Native APIs, so tests/mobile/browse-region.test.mjs can run it.

export type RegionLike = { id: string; name: string; level: string; parent_id: string | null; sort_order: number };

/** Regions by sort order, then name. */
export function byOrder(a: RegionLike, b: RegionLike): number {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
}

export type RegionName = { kind: "malaysia" } | { kind: "region"; short: string; full: string };

/**
 * What to call the saved region: "Petaling Jaya" where there is little room, "Petaling Jaya, Selangor"
 * elsewhere. Null while it is not known (`undefined`) or cannot be named yet, so nothing wrong is said.
 */
export function regionName(saved: string | null | undefined, regions: readonly RegionLike[]): RegionName | null {
  if (saved === undefined) return null;
  if (saved === null) return { kind: "malaysia" };
  const region = regions.find(({ id }) => id === saved);
  if (!region) return null;
  if (region.level === "country") return { kind: "malaysia" };
  const state = region.level === "area" ? regions.find(({ id }) => id === region.parent_id) : undefined;
  return { kind: "region", short: region.name, full: state ? `${region.name}, ${state.name}` : region.name };
}

const areasOf = (regions: readonly RegionLike[], stateId: string) =>
  regions.filter(({ level, parent_id }) => level === "area" && parent_id === stateId).sort(byOrder);

/** The state whose areas the picker opens with, or null for the list of states. */
export function startState(saved: string | null | undefined, regions: readonly RegionLike[]): string | null {
  const region = saved ? regions.find(({ id }) => id === saved) : undefined;
  if (region?.level === "area") return region.parent_id;
  return region?.level === "state" && areasOf(regions, region.id).length > 0 ? region.id : null;
}

/** `opens`: the row shows the state's areas; the others are choices, and `id` is what is saved. */
export type RegionRow = { kind: "malaysia" | "wholeState" | "place"; id: string | null; name: string; current: boolean; opens: boolean };

/** The picker's rows: all of Malaysia and the states, or one whole state and its areas. */
export function regionRows(saved: string | null | undefined, regions: readonly RegionLike[], stateId: string | null): RegionRow[] {
  const chosen = saved ? regions.find(({ id }) => id === saved) : undefined;
  const state = stateId ? regions.find(({ id }) => id === stateId) : undefined;
  if (state)
    return [
      { kind: "wholeState", id: state.id, name: state.name, current: saved === state.id, opens: false },
      ...areasOf(regions, state.id).map(({ id, name }): RegionRow => ({ kind: "place", id, name, current: saved === id, opens: false })),
    ];
  return [
    { kind: "malaysia", id: null, name: "", current: saved === null || chosen?.level === "country", opens: false },
    ...regions
      .filter(({ level }) => level === "state")
      .sort(byOrder)
      .map(({ id, name }): RegionRow => ({
        kind: "place",
        id,
        name,
        current: saved === id || (chosen?.level === "area" && chosen.parent_id === id),
        opens: areasOf(regions, id).length > 0,
      })),
  ];
}

/** Whether nothing at all is planned in the region, not only nothing for the user's interests. */
export function regionIsEmpty(sections: readonly { items: readonly unknown[] }[] | undefined): boolean {
  return sections !== undefined && sections.every(({ items }) => items.length === 0);
}
