// The pinned-category rules of the web's PinsDialog (T-W2.02, D-19), as pure functions so the
// sheet and its tests share them. A copy until the helpers move to frontend/shared after A1.
import { MAX_CATEGORY_PINS } from "../../lib/schemas";

export type Interest = { category_id: string; self_skill: number };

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

/** Sets the level of an interest, adding the interest when it is new. */
export function setLevel(interests: readonly Interest[], id: string, level: number): Interest[] {
  return interests.some((item) => item.category_id === id)
    ? interests.map((item) => (item.category_id === id ? { ...item, self_skill: level } : item))
    : [...interests, { category_id: id, self_skill: level }];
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

/** The pins that have a level: only those can be saved. */
export function validPins(pins: readonly string[], interests: readonly Interest[]): string[] {
  return pins.filter((id) => interests.some((item) => item.category_id === id));
}

/** What a category's row allows: pinning needs a level and a free slot; the last pin stays. */
export function rowRules(
  id: string,
  pins: readonly string[],
  interests: readonly Interest[],
): { level: number | undefined; pinned: boolean; lastPin: boolean; pinDisabled: boolean; removeDisabled: boolean } {
  const level = interests.find((item) => item.category_id === id)?.self_skill;
  const pinned = pins.includes(id);
  const valid = validPins(pins, interests);
  const lastPin = pinned && (pins.length === 1 || (level !== undefined && valid.length === 1));
  return {
    level,
    pinned,
    lastPin,
    pinDisabled: lastPin || (!pinned && (pins.length >= MAX_CATEGORY_PINS || level === undefined)),
    removeDisabled: interests.length === 1 || lastPin,
  };
}
