// The chat room's timeline and poll rules are a copy of the web's: apart from the imports, the two
// files are the same text, so the web's timeline.test.ts holds for the app too.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildRows, hasUnreadDot, noticeText, previewParts } from "../../frontend/mobile/src/l4-features/chat/timeline.ts";

const rules = (path) => {
  const text = readFileSync(new URL(`../../frontend/${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  return text.slice(text.indexOf("/** A message the viewer sent"));
};
const message = (id, over = {}) => ({
  id,
  kind: "text",
  body: `text ${id}`,
  user_id: "u1",
  sender_name: "Mei",
  sender_is_organiser: false,
  created_at: "2026-12-24T10:00:00Z",
  system_code: null,
  system_params: null,
  poll: null,
  ...over,
});

test("the rules are the web's, line for line", () => {
  assert.equal(rules("mobile/src/l4-features/chat/timeline.ts"), rules("web/src/features/chat/timeline.ts"));
});

test("the app's copy runs: runs of messages, a day heading, a pending send last", () => {
  const rows = buildRows(
    [message("1"), message("2", { created_at: "2026-12-24T10:01:00Z" }), message("3", { created_at: "2026-12-24T17:00:00Z" })],
    [{ clientId: "c1", body: "mine", status: "sending", createdAt: "2026-12-24T17:01:00Z" }],
    "me",
  );
  assert.deepEqual(rows.map((row) => row.key), ["1", "2", "3", "pending:c1"]);
  assert.deepEqual(rows.map((row) => row.showSender), [true, false, true, true]);
  // 17:00 UTC is after midnight in Kuala Lumpur, so a new day starts.
  assert.deepEqual(rows.map((row) => row.day !== null), [true, false, true, false]);
  assert.equal(rows[3].own, true);
});

test("confirmed teams have their own notice", () => {
  assert.equal(noticeText(message("1", { kind: "system", system_code: "teams_confirmed" }), "en").key, "chat:notice.teamsConfirmed");
});

test("an unknown notice reads as a generic update, and a muted chat gives no dot", () => {
  assert.equal(noticeText(message("1", { kind: "system", system_code: "later" }), "en").key, "chat:notice.other");
  const chat = { unread_count: 2, muted_until: null, last_message: message("1", { kind: "poll", body: "Where?" }) };
  assert.deepEqual(previewParts(chat, "me"), { kind: "poll", question: "Where?" });
  assert.equal(hasUnreadDot([chat], new Date()), true);
  assert.equal(hasUnreadDot([{ ...chat, muted_until: "2100-01-01T00:00:00Z" }], new Date()), false);
});
