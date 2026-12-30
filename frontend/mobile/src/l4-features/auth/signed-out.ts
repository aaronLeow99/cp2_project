// What the phone forgets when nobody is signed in any more. No React Native APIs, so
// tests/mobile/signed-out.test.mjs can run it.
import { useDrafts } from "../../lib/drafts-store";
import { useToasts } from "../../lib/toast-store";
import { useActivitySheet } from "../discovery/activity-sheet";
import { useExploreFilters } from "../discovery/browse-store";
import { forgetInvite } from "../invites/pending";
import { clearTeamsBenches } from "../teams/teams-bench";

/**
 * Clears the choices held in memory. After a lost login, an invitation nobody has used yet stays: it
 * may be the link that led to the sign-in screen.
 */
export function forgetChoices(reason: "signed out" | "login lost"): void {
  useToasts.getState().clear();
  useDrafts.getState().clear();
  useExploreFilters.getState().reset();
  useActivitySheet.getState().reset();
  clearTeamsBenches();
  forgetInvite(reason === "login lost");
}
