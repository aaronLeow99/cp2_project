// API error codes and the text each one shows (moved from the web's features/rsvp/api.ts for the
// Android app, A1.01). No browser or React APIs here.
import type { TranslationKey } from "./keys";

/** The API error code of a failed answer (backend core/errors.py shape), if it has one. */
export function apiErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("error" in error))
    return undefined;
  const inner = (error as { error: unknown }).error;
  if (typeof inner !== "object" || inner === null || !("code" in inner))
    return undefined;
  const code = (inner as { code: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/** One message per RSVP API code (T-W3.02 plan, section 6); anything else is the general one. */
export const rsvpErrorKeys: Readonly<Record<string, TranslationKey>> = {
  ACTIVITY_FULL: "errors:rsvp.full",
  WAITLIST_FULL: "errors:rsvp.waitlistFull",
  RSVP_TIME_CONFLICT: "errors:rsvp.timeConflict",
  OFFER_EXPIRED: "errors:rsvp.offerExpired",
  ACTIVITY_CANCELLED: "errors:rsvp.cancelled",
  EMAIL_NOT_VERIFIED: "errors:rsvp.verify",
  INVITE_EXPIRED: "activity:invites.expired",
  INVITE_EXHAUSTED: "activity:invites.exhausted",
  INVITE_REVOKED: "activity:invites.revoked",
  INVITE_INVALID: "activity:invites.invalid",
  HOST_CANNOT_LEAVE: "errors:activity.hostCannotLeave",
  RSVP_BLOCKED_BY_ORGANISER: "activity:manage.blocked",
  RSVP_INVALID_TRANSITION: "errors:rsvp.changed",
  STALE_ACTIVITY_VERSION: "errors:rsvp.stale",
  PERMISSION_DENIED: "errors:rsvp.denied",
  LEVEL_REQUIRED: "errors:rsvp.levelRequired",
  LEVEL_NOT_ASKED: "errors:rsvp.levelNotAsked",
  IDEMPOTENCY_CONFLICT: "errors:rsvp.levelConflict",
};
