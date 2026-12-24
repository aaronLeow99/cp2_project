import type { Schemas } from "./api";

/** Crawler-facing entry. The renderer hands the browser off to the activity page. */
export function activitySharePath(slug: string) {
  return "/share/activity/" + encodeURIComponent(slug);
}

type Shared = Pick<Schemas["ActivityView"], "status" | "visibility" | "ends_at">;

/** Whether an activity has a link to share: not an invite-only, cancelled or past one. */
export function canShare(activity: Shared, now: Date): boolean {
  return (
    activity.status === "published" &&
    activity.visibility !== "invite_only" &&
    now.getTime() < Date.parse(activity.ends_at)
  );
}

/** Copies the activity's link. False when the browser refuses. */
export async function copyActivityLink(slug: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(window.location.origin + activitySharePath(slug));
    return true;
  } catch {
    return false;
  }
}
