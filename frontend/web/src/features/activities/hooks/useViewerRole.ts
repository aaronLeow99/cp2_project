import type { Schemas } from "../../../lib/api";

/**
 * Who the viewer is for one activity, and what they may do. The server decides both
 * (`ActivityView.viewer`, T-W3.02); this file only reshapes them, so no component and no hook in
 * the web app holds permission logic (ui-spec "Never"). Components read `Viewer`.
 */

export type ViewerRole =
  | { kind: "host" }
  | { kind: "member" }
  | { kind: "offered"; until: string | null }
  | { kind: "waitlisted" }
  | { kind: "visitor" };

export type ViewerAction = Schemas["ViewerAction"];
export type JoinBlocked = Schemas["JoinBlocked"];
export type ViewerRsvp = Schemas["ViewerRsvp"];

export interface Viewer {
  role: ViewerRole;
  /** What the server allows now; a button shows only for an action listed here. */
  actions: readonly ViewerAction[];
  /** Why a visitor cannot join, when they cannot. */
  joinBlocked: JoinBlocked | null;
  /** The viewer's active RSVP, whose version accept and leave send. */
  rsvp: ViewerRsvp | null;
  /** The viewer's last level in this category, to pre-fill the level dialog (ADR 0026). */
  lastLevel: RsvpLevel | null;
}

type RsvpLevel = Schemas["LevelChange"]["level"];

type Activity = Pick<Schemas["ActivityView"], "viewer">;

/**
 * The viewer as the API returned it. `viewer` is null only without a session, which the
 * signed-in pages never have; they then show a visitor who may do nothing.
 */
export function viewerOf(activity: Activity): Viewer {
  const viewer = activity.viewer;
  if (!viewer)
    return {
      role: { kind: "visitor" },
      actions: [],
      joinBlocked: null,
      rsvp: null,
      lastLevel: null,
    };
  const role: ViewerRole =
    viewer.role === "offered"
      ? { kind: "offered", until: viewer.rsvp?.offer_expires_at ?? null }
      : { kind: viewer.role };
  return {
    role,
    actions: viewer.actions,
    joinBlocked: viewer.join_blocked,
    rsvp: viewer.rsvp,
    lastLevel: viewer.last_level ?? null,
  };
}

/** The viewer of a loaded activity; undefined while it loads. */
export function useViewerRole(activity: Activity | undefined): Viewer | undefined {
  return activity ? viewerOf(activity) : undefined;
}
