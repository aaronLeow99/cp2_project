// The Create form's own rules (A1.04): the calendar, the steps and the saved draft.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createValues } from "../../frontend/mobile/src/lib/schemas.ts";
import { addMonths, minuteChoices, monthOf, monthWeeks } from "../../frontend/mobile/src/lib/month-grid.ts";
import { EMPTY_VALUES, parseDraft, serializeDraft } from "../../frontend/mobile/src/l4-features/create/draft.ts";
import { fieldToFocus, firstStepWithError, shownErrors, STEP_FIELDS } from "../../frontend/mobile/src/l4-features/create/steps.ts";

test("a month's weeks run from Monday to Sunday", () => {
  const december = monthWeeks("2026-12"); // 1 December 2026 is a Tuesday
  assert.deepEqual(december[0].slice(0, 3), [null, "2026-12-01", "2026-12-02"]);
  assert.deepEqual(december.at(-1), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null, null]);
  assert.ok(december.every((week) => week.length === 7));
  // February 2027 starts on a Monday and fills four weeks exactly.
  assert.equal(monthWeeks("2027-02").length, 4);
  assert.equal(monthWeeks("2028-02").flat().filter(Boolean).length, 29);
});

test("months change over the end of a year", () => {
  assert.equal(monthOf("2026-12-24"), "2026-12");
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
});

test("minutes are every 5, and keep another one that is already chosen", () => {
  assert.equal(minuteChoices("").length, 12);
  assert.equal(minuteChoices("19:30").length, 12);
  assert.deepEqual(minuteChoices("19:37").slice(7, 9), ["35", "37"]);
});

test("every field of the form is in exactly one step", () => {
  assert.deepEqual(STEP_FIELDS.flat().sort(), Object.keys(createValues.shape).sort());
});

test("the first step that needs fixing is found", () => {
  assert.equal(firstStepWithError({}), null);
  assert.equal(firstStepWithError({ fee: {}, venue: {} }), 1);
  assert.equal(firstStepWithError({ gear_items: {} }), 2);
});

const draft = { values: { ...EMPTY_VALUES, title: "Badminton doubles", max_players: NaN } };

test("a draft comes back for its own account only", () => {
  const text = serializeDraft("me", draft);
  assert.equal(parseDraft(text, "me").values.title, "Badminton doubles");
  assert.equal(parseDraft(text, "someone-else"), null);
  assert.equal(parseDraft(null, "me"), null);
  assert.equal(parseDraft("{", "me"), null);
  assert.equal(parseDraft(JSON.stringify({ user: "me", values: { title: "Old form" } }), "me"), null);
});

test("an emptied number is refused by the form after a restart, not turned into zero", () => {
  const { values } = parseDraft(serializeDraft("me", draft), "me");
  assert.equal(createValues.shape.max_players.safeParse(values.max_players).success, false);
});

test("an unanswered request and a server draft are kept; broken ones are dropped", () => {
  const request = { key: "k", body: { title: "T" } };
  const server = { id: "a", version: 1 };
  assert.deepEqual(parseDraft(serializeDraft("me", { ...draft, request }), "me").request, request);
  assert.deepEqual(parseDraft(serializeDraft("me", { ...draft, server }), "me").server, server);
  const broken = parseDraft(serializeDraft("me", { ...draft, request: { key: 1 }, server: { id: "a" } }), "me");
  assert.equal(broken.request, undefined);
  assert.equal(broken.server, undefined);
});

test("after a failed check the cursor goes to the first wrong field only when that field is typed", () => {
  const when = STEP_FIELDS[1];
  assert.equal(fieldToFocus(when, (field) => ["date", "venue"].includes(field)), null);
  assert.equal(fieldToFocus(when, (field) => ["venue", "address"].includes(field)), "venue");
  assert.equal(fieldToFocus(when, () => false), null);
});

test("only messages from the form's own rules are checked again, not the server's", () => {
  const errors = { start: { type: "custom" }, end: { type: "too_small" }, venue: { message: "from the server" } };
  assert.deepEqual(shownErrors(STEP_FIELDS.flat(), (field) => errors[field]), ["start", "end"]);
});
