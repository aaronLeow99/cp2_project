import { describe, expect, it } from "vitest";
import type { WebFormValues } from "../../lib/schemas";
import { draftView } from "../../test/draft";
import type { Activity } from "./api";
import { shownValues, valuesOf } from "./details";
import { EMPTY_VALUES } from "./draft";
import { activityBody } from "./publish";

/** As a host types it: spaces, a note for a price that is off again, a name in small letters. */
const TYPED: WebFormValues = {
  ...EMPTY_VALUES,
  title: "  Friday doubles ",
  description: "Bring water.\n",
  category_id: "cat-badminton",
  date: "2026-12-18",
  start: "22:00",
  end: "00:30",
  area_id: "area-pj",
  venue: " court one ",
  address: "1 Jalan SS2 ",
  meeting_point: "  Main entrance",
  tags: ["indoors", "badminton"],
  payment_note: "Cash",
  fee: "12",
  host_plays: false,
  gear_items: [{ kind: "shared", label: "Net" }],
};
const PLACE = { venue: "Court One", area_id: "area-pj", address: "1 Jalan SS2" };
const venue = { id: "venue-1", name: "Court One", area_id: "area-pj", address: "1 Jalan SS2" };
const onServer = (values: WebFormValues, over: object = {}) =>
  ({ ...draftView(activityBody(values, "venue-1"), PLACE), ...over }) as Activity;

describe("what the host sees of a draft on the server", () => {
  it("stays the same object for a draft that was just created", () => {
    expect(shownValues(TYPED, onServer(TYPED))).toBe(TYPED);
    const paid = { ...TYPED, paid: true, fee: "12.50", payment_note: " Cash " };
    expect(shownValues(paid, onServer(paid))).toBe(paid);
    // The order of the tags says nothing.
    expect(shownValues(TYPED, onServer(TYPED, { tags: ["badminton", "indoors"] }))).toBe(TYPED);
    // A draft from an older page has no visibility.
    const before = { ...TYPED, visibility: undefined };
    expect(shownValues(before, onServer(before))).toBe(before);
  });

  it.each([
    [{ title: "Saturday doubles" }],
    [{ description: "" }],
    [{ category_id: "cat-chess" }],
    [{ visibility: "invite_only" }],
    [{ starts_at: "2026-12-18T14:30:00Z" }],
    [{ ends_at: "2026-12-18T17:00:00Z" }],
    [{ venue: { ...venue, address: "2 Jalan SS2" } }],
    [{ venue: { ...venue, name: "Court Two" } }],
    [{ venue: { ...venue, area_id: "area-kl" } }],
    [{ meeting_point: null }],
    [{ tags: ["badminton"] }],
    [{ teams_enabled: true }],
    [{ min_players: 4 }],
    [{ max_players: 12 }],
    [{ waitlist_capacity: 0 }],
    [{ level: "beginner" }],
    [{ fee_minor_units: 1500, payment_note: "Cash" }],
  ])("is the server's after a change of %j", (change) => {
    const now = onServer(TYPED, change);
    const shown = shownValues(TYPED, now);
    expect(shown).toEqual({
      ...valuesOf(now),
      host_plays: false,
      gear_items: [{ kind: "shared", label: "Net" }],
    });
    // Seen once, it is no change any more.
    expect(shownValues(shown, now)).toBe(shown);
  });

  it("notices another note of a paid activity", () => {
    const paid = { ...TYPED, paid: true };
    expect(shownValues(paid, onServer(paid, { payment_note: "Bank transfer" }))).toMatchObject({
      paid: true,
      fee: "12",
      payment_note: "Bank transfer",
    });
  });
});
