import { router } from "expo-router";

import type { OpenedFrom } from "../rsvp/attribution";

/** Opens an activity's full page (a card on Home or Explore opens the sheet first, `openActivitySheet`); `from` travels inside the app only, for join attribution (ADR 0014). */
export function openActivity(id: string, from: OpenedFrom): void {
  router.push({ pathname: "/activities/[id]", params: { id, ...from } });
}
