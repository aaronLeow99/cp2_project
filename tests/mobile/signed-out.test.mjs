// What the phone forgets when nobody is signed in any more.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { forgetChoices } from "../../frontend/mobile/src/l4-features/auth/signed-out.ts";
import { openActivitySheet, useActivitySheet } from "../../frontend/mobile/src/l4-features/discovery/activity-sheet.ts";
import { useExploreFilters } from "../../frontend/mobile/src/l4-features/discovery/browse-store.ts";
import { NO_FILTERS } from "../../frontend/mobile/src/l4-features/discovery/explore-filters.ts";
import { currentInvite, rememberRedeemed, stashInvite, waitingInvite } from "../../frontend/mobile/src/l4-features/invites/pending.ts";
import { startByHand, teamsBench } from "../../frontend/mobile/src/l4-features/teams/teams-bench.ts";
import { useDrafts } from "../../frontend/mobile/src/lib/drafts-store.ts";

const explore = () => {
  const { text, searched, filters, sort } = useExploreFilters.getState();
  return { text, searched, filters, sort };
};

beforeEach(() => {
  forgetChoices("signed out");
  useExploreFilters.setState({ text: "doubles", searched: "doubles", sort: "fee_asc", filters: { ...NO_FILTERS, cat: "sports", date: "today", price: "free" } });
  useDrafts.getState().set("room", "Hello");
  openActivitySheet({ id: "a", title: "Doubles" }, { source: "explore" });
  startByHand(teamsBench("a"), { version: 0, teams: null, without_team: [], roster_token: "t" }, 2);
});

for (const reason of ["signed out", "login lost"])
  test(`the next user gets no search, filters, unsent text, unconfirmed teams or open activity (${reason})`, () => {
    forgetChoices(reason);
    assert.deepEqual(explore(), { text: "", searched: "", filters: NO_FILTERS, sort: "soonest" });
    assert.deepEqual(useDrafts.getState().byRoom, {});
    assert.deepEqual(teamsBench("a").getState().work, {});
    assert.deepEqual([useActivitySheet.getState().shown, useActivitySheet.getState().open], [null, false]);
  });

test("signing out drops a waiting invitation, used or not", () => {
  stashInvite("game", "token");
  forgetChoices("signed out");
  assert.equal(waitingInvite(), undefined);
  stashInvite("game", "token");
  rememberRedeemed(currentInvite("game", "mei"), "mei");
  forgetChoices("signed out");
  assert.equal(currentInvite("game", "mei"), undefined);
});

test("after a lost login the link that led to the sign-in page still works, but a used one does not", () => {
  stashInvite("game", "token");
  forgetChoices("login lost");
  assert.equal(waitingInvite(), "game");
  rememberRedeemed(currentInvite("game", "mei"), "mei");
  forgetChoices("login lost");
  assert.equal(currentInvite("game", "mei"), undefined);
});
