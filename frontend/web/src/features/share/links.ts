export { activitySharePath } from "../../lib/activity-links";

export function shareJoinPath(slug: string) {
  return "/a/" + encodeURIComponent(slug) + "?from=share";
}
