import { router } from "expo-router";

import type { OpenedFrom } from "../rsvp/attribution";

/** Opens an activity's screen; `from` travels inside the app only, for join attribution (ADR 0014). */
export function openActivity(id: string, from: OpenedFrom): void {
  router.push({ pathname: "/activities/[id]", params: { id, ...from } });
}
