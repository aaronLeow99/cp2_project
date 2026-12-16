import type { Schemas } from "../../../lib/api";
import { useSession } from "../../auth/api";
import { useMyRsvpFor, useUpcomingRsvps } from "../../rsvp/api";

/**
 * Who the viewer is for one activity. This file is the only place in the web app that decides it
 * (ui-spec "Never": no permission logic in components). Until T-W3.02 it compares the session with
 * `organiser_id` and reads the viewer's own RSVP; T-W3.02 replaces the body with the role and
 * allowed actions returned by the API, and the components keep reading `ViewerRole`.
 */

export type ViewerRole =
  | { kind: "host" }
  | { kind: "member" }
  | { kind: "offered"; until: string | null }
  | { kind: "waitlisted" }
  | { kind: "visitor" };

type Activity = Pick<Schemas["ActivityView"], "id" | "organiser_id">;
type Rsvp = Pick<Schemas["PersonalRsvp"], "status" | "offer_expires_at">;

/** The decision itself, for the hook and its tests. */
export function viewerRole(
  activity: Activity,
  userId: string | undefined,
  rsvp: Rsvp | null | undefined,
): ViewerRole {
  if (userId !== undefined && activity.organiser_id === userId) return { kind: "host" };
  switch (rsvp?.status) {
    case "confirmed":
      return { kind: "member" };
    case "offered":
      return { kind: "offered", until: rsvp.offer_expires_at };
    case "waitlisted":
      return { kind: "waitlisted" };
    default:
      // No RSVP, or one that ended (cancelled, expired, withdrawn).
      return { kind: "visitor" };
  }
}

/**
 * The viewer's role once the session and their RSVP are known; `undefined` while loading. If the
 * RSVP cannot be loaded the viewer counts as a visitor: the page then shows less, never more (the
 * address and Maps link come from the server, which applies INV-20 on its own).
 */
export function useViewerRole(activity: Activity | undefined): ViewerRole | undefined {
  const session = useSession();
  const rsvp = useMyRsvpFor(activity?.id);
  if (!activity || session.isPending || rsvp.isPending) return undefined;
  return viewerRole(activity, session.data?.id, rsvp.isError ? null : rsvp.data);
}

/** The most upcoming RSVPs one request returns (the API's page limit). */
const LIST_RSVPS = 100;

/**
 * The viewer's role for each activity in a list (Explore's "Hosting" and "Joined" tags), from the
 * session and one request for the viewer's upcoming RSVPs. A list shows only activities that have
 * not started, which are the ones that request covers. Returns `undefined` for an activity while
 * the RSVPs load; if they cannot be loaded, the viewer counts as a visitor except where they host.
 */
export function useViewerRoles(): (activity: Activity) => ViewerRole | undefined {
  const session = useSession();
  const rsvps = useUpcomingRsvps(LIST_RSVPS);
  const byActivity = new Map((rsvps.data ?? []).map((rsvp) => [rsvp.activity_id, rsvp]));
  return (activity) => {
    const userId = session.data?.id;
    if (userId !== undefined && activity.organiser_id === userId) return { kind: "host" };
    if (rsvps.isPending) return undefined;
    return viewerRole(activity, userId, byActivity.get(activity.id));
  };
}
