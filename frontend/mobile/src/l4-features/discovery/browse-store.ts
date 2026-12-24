// The browse lists' filters live in screen state, not in a URL (a1.03 decision 4): they survive
// switching tabs, not an app restart. One store for Explore, which holds the search
// too (a1.03 shell: Search is part of Explore).
import { create } from "zustand";

import type { Price, When } from "./explore-filters";

export type BrowseState = {
  /** Category code, or null for "All" (Explore only). */
  cat: string | null;
  /** A region id, "all", or null for the home area. */
  area: string | null;
  when: When;
  price: Price | null;
  setCat: (cat: string | null) => void;
  setArea: (area: string | null) => void;
  setWhen: (when: When) => void;
  setPrice: (price: Price | null) => void;
  /** Clears the day, price and area, as the web's "Clear filters" (the category stays). */
  clear: () => void;
  /** Back to the defaults, category included: the next user starts fresh. */
  reset: () => void;
};

function createBrowseStore() {
  return create<BrowseState>((set) => ({
    cat: null,
    area: null,
    when: "any",
    price: null,
    setCat: (cat) => set({ cat }),
    setArea: (area) => set({ area }),
    setWhen: (when) => set({ when }),
    setPrice: (price) => set({ price }),
    clear: () => set({ when: "any", price: null, area: null }),
    reset: () => set({ cat: null, when: "any", price: null, area: null }),
  }));
}

export const useExploreFilters = createBrowseStore();

/** True when something other than the defaults is set, so "Clear filters" has an effect. */
export function canClear(state: Pick<BrowseState, "area" | "when" | "price">): boolean {
  return state.area !== null || state.when !== "any" || state.price !== null;
}
