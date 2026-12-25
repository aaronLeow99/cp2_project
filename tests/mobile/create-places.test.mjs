// The place search and the tags of the Create and Edit forms (A1.11).
import assert from "node:assert/strict";
import { test } from "node:test";

import { fittingTags, nameNewPlace, pickArea, pickVenue, placeSuggestions } from "../../frontend/mobile/src/l4-features/create/places.ts";

const venue = (id, area_id, name, address = `Jalan ${id}`) => ({ id, area_id, name, address });
const venues = [venue("v1", "kl", "Court Bangsar"), venue("v2", "pj", "Court Utama"), venue("v3", "pj", "Sports hall", "Court road 3")];
const regions = [
  { id: "sel", level: "state", name: "Selangor" },
  { id: "pj", level: "area", name: "Petaling Jaya", parent_id: "sel" },
  { id: "kl", level: "area", name: "Bangsar", parent_id: "sel" },
];
/** Each suggestion as one word: a place's or an area's id, or the new name. */
const found = (text, area = "", home = "", list = venues) => placeSuggestions(text, list, regions, area, home).map((item) => item.venue?.id ?? item.area?.id ?? `new:${item.name}`);

test("an empty box offers the saved places, those of the chosen or else the home area first", () => {
  assert.deepEqual(found(""), ["v1", "v2", "v3"]);
  assert.deepEqual(found("", "pj"), ["v2", "v3", "v1"]);
  assert.deepEqual(found("", "", "pj"), ["v2", "v3", "v1"]);
  assert.deepEqual(found("", "", "", Array.from({ length: 9 }, (_, index) => venue(`x${index}`, "kl", "Court"))).length, 5);
});

test("a name comes before an address, then the areas, then the text as a new place", () => {
  assert.deepEqual(found(" court "), ["v1", "v2", "v3", "new:court"]);
  assert.deepEqual(found("bangsar"), ["v1", "kl", "new:bangsar"]);
  // A state is not an area, and one letter is too little to look for areas.
  assert.deepEqual(found("selangor"), ["new:selangor"]);
  assert.deepEqual(found("j", "", "", []), ["new:j"]);
});

test("a known name is a new place only in another area", () => {
  assert.deepEqual(found("Court Utama", "pj"), ["v2"]);
  assert.deepEqual(found("Court Utama", "kl"), ["v2", "new:Court Utama"]);
});

/** The part of React Hook Form these use. */
function formWith(values) {
  const state = { venue: "", venue_id: "", area_id: "", address: "", ...values };
  return { state, getValues: (name) => state[name], setValue: (name, value) => void (state[name] = value) };
}

test("a saved place brings its area and address, and takes the address along when it leaves", () => {
  const form = formWith({ address: "typed before" });
  pickVenue(form, venues[1]);
  assert.deepEqual(form.state, { venue: "Court Utama", venue_id: "v2", area_id: "pj", address: "Jalan v2" });
  nameNewPlace(form, "Court 9");
  assert.deepEqual(form.state, { venue: "Court 9", venue_id: "", area_id: "pj", address: "" });
});

test("an address typed for a new place stays with another name or area", () => {
  const form = formWith({ venue: "Court 9", area_id: "pj", address: "Jalan 9" });
  nameNewPlace(form, "Court 10");
  assert.deepEqual(form.state, { venue: "Court 10", venue_id: "", area_id: "pj", address: "Jalan 9" });
  pickArea(form, "kl");
  assert.deepEqual(form.state, { venue: "", venue_id: "", area_id: "kl", address: "Jalan 9" });
});

test("another category keeps only the tags that also go with it", () => {
  const catalogue = [
    { code: "doubles", categories: ["badminton"] },
    { code: "indoor", categories: ["badminton", "gym"] },
  ];
  assert.deepEqual(fittingTags(["doubles", "indoor", "retired"], catalogue, "gym"), ["indoor"]);
  assert.deepEqual(fittingTags(["doubles"], catalogue, undefined), []);
});
