// Which activity the sheet over Home and Explore shows (ui-spec 7.2 ActivityPanel, D-39). No React
// Native APIs, so tests/mobile/activity-sheet.test.mjs can run it.
import { create } from "zustand";

import type { Activity } from "../../lib/models";
import type { OpenedFrom } from "../rsvp/attribution";

type Shown = {
  /** As the list had it: shown at once, until the server's answer is there. */
  activity: Activity;
  /** Where the card was, for join attribution (ADR 0014). */
  from: OpenedFrom;
  /** Counts the openings, so each one starts fresh. */
  opened: number;
};

type ActivitySheetState = {
  /** Kept while the sheet leaves, so it does not empty on its way out. */
  shown: Shown | null;
  open: boolean;
  show: (activity: Activity, from: OpenedFrom) => void;
  close: () => void;
  /** Forgets the activity too: the next user must not find it. */
  reset: () => void;
};

export const useActivitySheet = create<ActivitySheetState>((set) => ({
  shown: null,
  open: false,
  show: (activity, from) => set(({ shown }) => ({ shown: { activity, from, opened: (shown?.opened ?? 0) + 1 }, open: true })),
  close: () => set({ open: false }),
  reset: () => set({ shown: null, open: false }),
}));

/** A card on Home or Explore opens the sheet over its list; everything else opens the page (`openActivity`). */
export const openActivitySheet = (activity: Activity, from: OpenedFrom): void => useActivitySheet.getState().show(activity, from);
