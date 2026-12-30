// The cached pages of a chat room: no message twice, order kept, counts only from newer answers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { append, holdsPoll, lastIdOf, messagesOf, patchPoll } from "../../frontend/mobile/src/l4-features/chat/pages.ts";
import { applyPollEvent, mergePoll } from "../../frontend/mobile/src/l4-features/chat/timeline.ts";

const message = (id, poll = null) => ({ id, body: id, poll });
const poll = { revision: 2, voters: 1, closed: false, closes_at: null, my_option_id: "a", options: [{ id: "a", label: "A", votes: 1 }, { id: "b", label: "B", votes: 0 }] };
const page = (...items) => ({ items, next_cursor: null, read_only: false });
// The newest page is first, and each page is oldest first.
const data = { pages: [page(message("3"), message("4", poll)), page(message("1"), message("2"))], pageParams: [undefined, "c"] };
const ids = (pages) => messagesOf(pages).map(({ id }) => id);

test("messages read oldest first over all pages, once each", () => {
  assert.deepEqual(ids(data), ["1", "2", "3", "4"]);
  assert.deepEqual(ids({ ...data, pages: [...data.pages, page(message("1"))] }), ["1", "2", "3", "4"]);
  assert.deepEqual(ids(undefined), []);
});

test("a message that arrives twice is added once, and read-only follows the answer", () => {
  const next = append(append(data, [message("4"), message("5")], false), [message("5")], true);
  assert.deepEqual(ids(next), ["1", "2", "3", "4", "5"]);
  assert.equal(next.pages[0].read_only, true);
  assert.equal(append(undefined, [message("5")], false), undefined);
});

test("a catch-up starts after the last message held", () => {
  assert.equal(lastIdOf(data), "4");
  assert.equal(lastIdOf({ pages: [page()], pageParams: [undefined] }), undefined);
  assert.equal(lastIdOf(undefined), undefined);
});

test("a poll takes newer counts only, and keeps the viewer's own choice", () => {
  const event = { messageId: "4", revision: 3, voters: 2, options: [{ id: "a", votes: 1 }, { id: "b", votes: 1 }] };
  const next = patchPoll(data, "4", (held) => applyPollEvent(held, event));
  const held = messagesOf(next).at(-1).poll;
  assert.equal(held.voters, 2);
  assert.equal(held.my_option_id, "a");
  assert.deepEqual(applyPollEvent(held, { ...event, revision: 2, voters: 9 }), held);
  assert.equal(mergePoll(held, { ...poll, my_option_id: "b" }).voters, 2);
  assert.equal(mergePoll(held, { ...poll, my_option_id: "b" }).my_option_id, "b");
  assert.equal(holdsPoll(next), true);
  assert.equal(holdsPoll({ pages: [page(message("1"))], pageParams: [undefined] }), false);
});

test("INV-22: chat text is drawn as plain text, never as markup or links", () => {
  for (const file of ["MessageRow", "PollCard", "Composer"]) {
    const source = readFileSync(new URL(`../../frontend/mobile/src/l4-features/chat/${file}.tsx`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /WebView|dangerouslySetInnerHTML|dataDetectorType|Linking|markdown/i, file);
  }
});
