import { privateKey } from "../auth/session-cache";

export const profileViews = (account: string | undefined) => privateKey(account, "profile-view");

export function profileKeys(account: string | undefined, username: string) {
  const view = [...profileViews(account), username] as const;
  return {
    header: [...view, "header"] as const,
    history: [...view, "history"] as const,
    stats: [...view, "stats"] as const,
    badges: [...view, "badges"] as const,
    groups: [...view, "groups"] as const,
  };
}
