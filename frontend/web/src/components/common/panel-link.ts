import { createContext } from "react";
import type { Location } from "react-router";

/**
 * How a card opens the activity panel (ui-spec 7.2, D-39). The router stays on the list, with the
 * activity's slug in the history state, and the address bar shows `/a/:slug` (`mask`). So the list
 * is never taken away, Back closes the panel, and a reload or a shared link opens the full page.
 */
export interface ActivityPanelOpener {
  /** Hover or focus: gets the panel's code and text, never activity data. */
  prepare: () => void;
  /** A press: reads the activity. */
  read: (slug: string) => void;
  /** The card that was used: the panel grows from it and gives the focus back to it. */
  from: (card: HTMLElement) => void;
}

/** Null where nothing can show the panel: there a card is a plain link to the page. */
export const PanelOpenerContext = createContext<ActivityPanelOpener | null>(null);

/** What the open panel shows. It keeps this while it closes, when the address has already changed. */
export interface OpenActivityPanel {
  slug: string;
  /** The card link's own state: where the activity was opened from, for join attribution. */
  state: unknown;
}

export const OpenPanelContext = createContext<OpenActivityPanel | null>(null);

/** The history state of a card's link that opens the panel. */
export function panelState(state: unknown, slug: string): Record<string, unknown> {
  return { ...(typeof state === "object" ? state : null), panel: slug };
}

/** The activity in the panel over this page, if there is one. */
export function openPanel({ mask, state }: Pick<Location, "mask" | "state">): string | null {
  const slug: unknown = (state as { panel?: unknown } | null)?.panel;
  return mask && typeof slug === "string" ? slug : null;
}

/** What the address bar shows: the activity while its panel is open. */
export function shownPath(location: Pick<Location, "mask" | "pathname" | "search">): string {
  const { pathname, search } = location.mask ?? location;
  return pathname + search;
}

/** Before the router starts: a reload of the panel's address opens the page, not the panel. */
export function forgetPanelOnLoad(history: History): void {
  const state = history.state as { masked?: unknown } | null;
  if (state?.masked) history.replaceState({ ...state, masked: undefined }, "");
}
