// The links the app copies. One domain serves the web app, the API and the share pages
// (docs/plans/deploy-azure.md), so they are built from the API's address.
import type { Activity } from "../../lib/models";

/** The page that shows an activity's preview and hands the browser on to it. */
export const activityLink = (origin: string, slug: string): string => `${origin.replace(/\/+$/, "")}/share/activity/${encodeURIComponent(slug)}`;

/** The invitation is in the fragment, which a browser never sends to a server. */
export const inviteLink = (origin: string, slug: string, token: string): string => `${activityLink(origin, slug)}#invite=${token}`;

/** An invite-only activity is shared through its invitations, not with a plain link. */
export function canShare(activity: Pick<Activity, "status" | "visibility" | "ends_at">, now: Date): boolean {
  return activity.status === "published" && activity.visibility !== "invite_only" && now.getTime() < Date.parse(activity.ends_at);
}

const LINK = /^(?:gatherx:\/\/\/?|https?:\/\/[^/]+\/|\/)(?:a|share\/activity)\/([A-Za-z0-9]{10})\/?(?:\?[^#]*)?(?:#(.*))?$/;
const TOKEN = /^invite=([A-Za-z0-9_-]{1,128})$/;

/** The activity and invitation in an opened link, or null for any other link. */
export function parseActivityLink(link: string): { slug: string; token: string | null } | null {
  const match = LINK.exec(link);
  if (!match) return null;
  return { slug: match[1], token: TOKEN.exec(match[2] ?? "")?.[1] ?? null };
}
