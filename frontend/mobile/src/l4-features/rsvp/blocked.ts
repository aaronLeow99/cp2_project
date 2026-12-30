// What a visitor who cannot join is told, by the server's reason. tests/mobile/viewer.test.mjs covers it.
import type { TranslationKey } from "../../lib/errors";
import type { JoinBlocked } from "../../lib/viewer";

type Told = { title: TranslationKey; line?: TranslationKey; /** The way on to other activities. */ explore?: true };

const TOLD: Partial<Record<JoinBlocked, Told>> = {
  invite_required: { title: "activity:invites.required" },
  // The banner above sends the link again.
  email_not_verified: { title: "activity:bar.verify" },
  full: { title: "activity:bar.full", line: "activity:bar.fullLine" },
  cancelled: { title: "activity:bar.cancelled", line: "activity:bar.cancelledLine" },
  removed: { title: "activity:manage.blocked", explore: true },
};

/** Otherwise it has started, or the viewer has no action at all: registration is over for them. */
export const blockedText = (reason: JoinBlocked | null): Told =>
  (reason && TOLD[reason]) ?? { title: "activity:bar.closed", line: "activity:bar.closedLine", explore: true };
