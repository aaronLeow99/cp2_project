// What the phone forgets when nobody is signed in any more.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { forgetChoices } from "../../frontend/mobile/src/l4-features/auth/signed-out.ts";
import { useExploreFilters } from "../../frontend/mobile/src/l4-features/discovery/browse-store.ts";
import { currentInvite, rememberRedeemed, stashInvite, waitingInvite } from "../../frontend/mobile/src/l4-features/invites/pending.ts";
import { useDrafts } from "../../frontend/mobile/src/lib/drafts-store.ts";

const filters = () => {
  const { cat, area, when, price } = useExploreFilters.getState();
  return { cat, area, when, price };
};

beforeEach(() => {
  forgetChoices("signed out");
  useExploreFilters.setState({ cat: "sports", area: "area-1", when: "today", price: "free" });
  useDrafts.getState().set("room", "Hello");
});

for (const reason of ["signed out", "login lost"])
  test(`the next user gets no filters or unsent text (${reason})`, () => {
    forgetChoices(reason);
    assert.deepEqual(filters(), { cat: null, area: null, when: "any", price: null });
    assert.deepEqual(useDrafts.getState().byRoom, {});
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
