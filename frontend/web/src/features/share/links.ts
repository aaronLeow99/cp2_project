/** Crawler-facing entry. The renderer hands the browser off to the activity page. */
export function activitySharePath(slug: string) {
  return "/share/activity/" + encodeURIComponent(slug);
}

export function shareJoinPath(slug: string) {
  return "/a/" + encodeURIComponent(slug) + "?from=share";
}
