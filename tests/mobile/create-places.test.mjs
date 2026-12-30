// The place search and the tags of the Create and Edit forms (A1.11).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { EMPTY_VALUES, parseDraft, serializeDraft } from "../../frontend/mobile/src/l4-features/create/draft.ts";
import { dropMisfitTags, fittingTags, nameNewPlace, pickArea, pickVenue, placeSuggestions } from "../../frontend/mobile/src/l4-features/create/places.ts";

const { QueryClient, QueryObserver } = createRequire(new URL("../../frontend/mobile/package.json", import.meta.url))("@tanstack/react-query");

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

const catalogue = [
  { code: "doubles", categories: ["badminton"] },
  { code: "indoor", categories: ["badminton", "gym"] },
];
const categories = [{ id: "c1", code: "badminton" }, { id: "c2", code: "gym" }];

test("another category keeps only the tags that also go with it", () => {
  assert.deepEqual(fittingTags(["doubles", "indoor", "retired"], catalogue, "gym"), ["indoor"]);
  const form = formWith({ category_id: "c2", tags: ["doubles", "indoor"] });
  dropMisfitTags(form, catalogue, categories);
  assert.deepEqual(form.state.tags, ["indoor"]);
});

/**
 * The form beside the tag catalogue, as ActivityFields runs them: it asks again when the category or the
 * catalogue changes. `answers` are the server's, one for each request.
 */
function formWithCatalogue(...answers) {
  const client = new QueryClient();
  const query = new QueryObserver(client, { queryKey: ["activity-tags"], retry: false, queryFn: () => answers.shift()() });
  const form = formWith({ category_id: "c1", tags: ["doubles", "indoor"] });
  const ask = () => dropMisfitTags(form, query.getCurrentResult().data, categories);
  query.subscribe(ask);
  /** The draft as the App writes it now, and reads it after a restart. */
  const stored = () => parseDraft(serializeDraft("me", { values: { ...EMPTY_VALUES, category_id: form.state.category_id, tags: form.state.tags } }), "me").values.tags;
  const choose = (id) => {
    form.setValue("category_id", id);
    ask();
  };
  return { client, query, form, stored, choose };
}

/** Until the observers have heard of the answer. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

test("another category while the tags are still loading: all stay, then only those that go with it", async () => {
  let arrive;
  const { client, query, form, stored, choose } = formWithCatalogue(() => new Promise((resolve) => (arrive = resolve)));
  choose("c2");
  await settled();
  assert.equal(query.getCurrentResult().status, "pending");
  assert.deepEqual(form.state.tags, ["doubles", "indoor"]);
  assert.deepEqual(stored(), ["doubles", "indoor"]);
  arrive(catalogue);
  await settled();
  assert.deepEqual(form.state.tags, ["indoor"]);
  assert.deepEqual(stored(), ["indoor"]);
  client.clear();
});

test("another category after the tags failed to load: all stay, until a retry brings them", async () => {
  const { client, query, form, stored, choose } = formWithCatalogue(() => Promise.reject(new Error("offline")), () => Promise.resolve(catalogue));
  await settled();
  assert.equal(query.getCurrentResult().status, "error");
  choose("c2");
  assert.deepEqual(form.state.tags, ["doubles", "indoor"]);
  assert.deepEqual(stored(), ["doubles", "indoor"]);
  await query.refetch();
  await settled();
  assert.deepEqual(form.state.tags, ["indoor"]);
  client.clear();
});

test("tags stay while the categories are loading, and in the category an activity was saved with", () => {
  const form = formWith({ category_id: "c2", tags: ["doubles", "retired"] });
  dropMisfitTags(form, catalogue, []);
  dropMisfitTags(form, catalogue, categories, "c2");
  assert.deepEqual(form.state.tags, ["doubles", "retired"]);
  dropMisfitTags(form, catalogue, categories, "c1");
  assert.deepEqual(form.state.tags, []);
});
