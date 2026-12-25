// What Explore searches and filters by. It lives in screen state, not in a URL (a1.03 decision 4): it
// survives switching tabs, not an app restart. The browse region is not part of it: that is a saved
// setting (ADR 0027).
import { create } from "zustand";

import { NO_FILTERS, type ExploreFilters, type Sort } from "./explore-filters";

export type BrowseState = {
  /** The search field as typed. Never logged, stored or sent as an event (a1.03 decision 9). */
  text: string;
  /** The text the list follows: `text` once no key has come for a moment, so the page is not redrawn per key. */
  searched: string;
  filters: ExploreFilters;
  sort: Sort;
  setText: (text: string) => void;
  setSort: (sort: Sort) => void;
  /** Changes some filters and leaves the others. */
  apply: (change: Partial<ExploreFilters>) => void;
  /** Explore opened from elsewhere: this category and nothing else, as a link to the web's Explore does. */
  showCategory: (cat: string) => void;
  /** Back to the start: the next user begins fresh. */
  reset: () => void;
};

/** How long a pause in typing starts the search. */
const PAUSE_MS = 250;

const START = { text: "", searched: "", filters: NO_FILTERS, sort: "soonest" } as const;

let pause: ReturnType<typeof setTimeout> | undefined;

export const useExploreFilters = create<BrowseState>((set) => ({
  ...START,
  setText: (text) => {
    clearTimeout(pause);
    // An emptied field shows the whole list at once.
    if (text.trim() === "") return set({ text, searched: "" });
    set({ text });
    pause = setTimeout(() => set({ searched: text }), PAUSE_MS);
  },
  setSort: (sort) => set({ sort }),
  apply: (change) => set(({ filters }) => ({ filters: { ...filters, ...change } })),
  showCategory: (cat) => {
    clearTimeout(pause);
    set({ ...START, filters: { ...NO_FILTERS, cat } });
  },
  reset: () => {
    clearTimeout(pause);
    set(START);
  },
}));
