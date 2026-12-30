// Links that open the app: `gatherx://a/<slug>`, until App Links exist (D-04). The invitation is taken
// out of the link before it becomes a route, so it is never in the navigation state.
import { stashInvite } from "../l4-features/invites/pending";
import { parseActivityLink } from "../l4-features/share/links";

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const link = parseActivityLink(path);
  if (!link) return path;
  if (link.token) stashInvite(link.slug, link.token);
  return `/activities/${link.slug}?source=share_link`;
}
