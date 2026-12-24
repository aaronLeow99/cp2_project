// Who the viewer is for one activity, and what they may do, after the web's
// frontend/web/src/features/activities/hooks/useViewerRole.ts (A1.03). The server decides both
// (`ActivityView.viewer`); this file only reshapes them, so no component holds permission logic.
// tests/mobile/viewer.test.mjs runs the web test file's cases against this copy.
import type { components } from "@gatherx/api-client";

type Schemas = components["schemas"];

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
  /** The viewer's last level in this category, to pre-fill the level sheet (ADR 0026). */
  lastLevel: Schemas["LevelChange"]["level"] | null;
}

type Activity = Pick<Schemas["ActivityView"], "viewer">;

/**
 * The viewer as the API returned it. `viewer` is null only without a session, which the signed-in
 * screens never have; they then show a visitor who may do nothing.
 */
export function viewerOf(activity: Activity): Viewer {
  const viewer = activity.viewer;
  if (!viewer) return { role: { kind: "visitor" }, actions: [], joinBlocked: null, rsvp: null, lastLevel: null };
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
