// The pinned-category rules of the web's PinsDialog (T-W2.02, D-19), as pure functions so the
// sheet and its tests share them. A copy until the helpers move to frontend/shared after A1.
import { MAX_CATEGORY_PINS } from "../../lib/schemas";

/** An interest is a category only: no level since ADR 0026. */
export type Interest = { category_id: string };

/** `ids` with the item at `index` swapped with its neighbour in `step` (-1 up, 1 down). */
export function movePin(ids: readonly string[], index: number, step: -1 | 1): string[] {
  const target = index + step;
  if (target < 0 || target >= ids.length) return [...ids];
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Adds the pin, or removes it when it is already pinned. */
export function togglePin(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

/** Adds the interest when it is new. */
export function addInterest(interests: readonly Interest[], id: string): Interest[] {
  return interests.some((item) => item.category_id === id) ? [...interests] : [...interests, { category_id: id }];
}

/** Removes an interest and its pin. */
export function removeInterest(
  interests: readonly Interest[],
  pins: readonly string[],
  id: string,
): { interests: Interest[]; pins: string[] } {
  return {
    interests: interests.filter((item) => item.category_id !== id),
    pins: pins.filter((item) => item !== id),
  };
}

/** The pins that are interests: only those can be saved. */
export function validPins(pins: readonly string[], interests: readonly Interest[]): string[] {
  return pins.filter((id) => interests.some((item) => item.category_id === id));
}

/** What a category's row allows: pinning needs the interest and a free slot; the last pin stays. */
export function rowRules(
  id: string,
  pins: readonly string[],
  interests: readonly Interest[],
): { interested: boolean; pinned: boolean; lastPin: boolean; pinDisabled: boolean; removeDisabled: boolean } {
  const interested = interests.some((item) => item.category_id === id);
  const pinned = pins.includes(id);
  const valid = validPins(pins, interests);
  const lastPin = pinned && (pins.length === 1 || (interested && valid.length === 1));
  return {
    interested,
    pinned,
    lastPin,
    pinDisabled: lastPin || (!pinned && (pins.length >= MAX_CATEGORY_PINS || !interested)),
    removeDisabled: interests.length === 1 || lastPin,
  };
}
