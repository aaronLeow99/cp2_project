import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { useSession } from "../auth/api";
import { isCurrentAccount, privateKey } from "../auth/session-cache";
import type { TranslationKey } from "../../lib/i18n";

export type MyRsvp = Schemas["PersonalRsvp"];
export type RsvpView = Schemas["RsvpView"];
export type JoinSource = Schemas["JoinSource"];
export type ReminderOffset = Schemas["ReminderSelection"]["offsets"][number];

export const rsvpKeys = {
  upcoming: (limit: number) => ["rsvps", "upcoming", limit] as const,
  reminders: (activityId: string, rsvpId: string) =>
    ["rsvps", "reminders", activityId, rsvpId] as const,
};

/** The user's active RSVPs that have not started yet, soonest first. */
export async function listUpcomingRsvps(limit: number): Promise<MyRsvp[]> {
  const { data } = await api.GET("/api/v1/users/me/rsvps", {
    params: { query: { upcoming: true, limit } },
  });
  if (!data) throw new AppError("errors:home.nextFailed");
  return data.items;
}

export function useUpcomingRsvps(limit: number) {
  const account = useSession().data?.id;
  return useQuery({
    queryKey: privateKey(account, ...rsvpKeys.upcoming(limit)),
    queryFn: () => listUpcomingRsvps(limit),
    enabled: Boolean(account),
  });
}

export function useRsvpReminders(activityId: string, rsvpId: string) {
  const account = useSession().data?.id;
  const client = useQueryClient();
  const queryKey = privateKey(account, ...rsvpKeys.reminders(activityId, rsvpId));
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await api.GET("/api/v1/users/me/rsvps", {
        params: { query: { activity_id: activityId } },
      });
      const rsvp = data?.items.find((item) => item.id === rsvpId);
      if (!rsvp) throw new AppError("notifications:reminders.loadFailed");
      return rsvp.reminder_offsets ?? [];
    },
    enabled: Boolean(account),
    refetchOnWindowFocus: "always",
  });
  const save = useMutation({
    mutationFn: (offsets: ReminderOffset[]) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account))
          throw new AppError("notifications:reminders.saveFailed");
        const { data } = await api.PUT("/api/v1/rsvps/{rsvp_id}/reminders", {
          headers,
          params: { path: { rsvp_id: rsvpId } },
          body: { offsets },
        });
        if (!data) throw new AppError("notifications:reminders.saveFailed");
        return data.offsets;
      }),
    onSuccess: (selected) => {
      if (isCurrentAccount(client, account)) client.setQueryData(queryKey, selected);
    },
  });
  return { query, save };
}

/**
 * A failed join, accept or cancel. `code` is the API error code when there was an answer;
 * `uncertain` means no clear answer came back (network failure or a 5xx), so a join may have been
 * applied and its retry reuses the same idempotency key.
 */
export class RsvpFailure extends AppError {
  constructor(
    key: TranslationKey,
    readonly code?: string,
    readonly uncertain = false,
  ) {
    super(key);
    this.name = "RsvpFailure";
  }
}

/** One message per API code (T-W3.02 plan, section 6); anything else is the general one. */
const KEYS: Record<string, TranslationKey> = {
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
};

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** The API error code of a failed answer (core/errors.py shape), if it has one. */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("error" in error)) return undefined;
  const inner = (error as { error: unknown }).error;
  if (typeof inner !== "object" || inner === null || !("code" in inner)) return undefined;
  const code = (inner as { code: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

async function send<T>(request: () => Promise<Answer<T>>, notFound?: TranslationKey): Promise<T> {
  let answer: Answer<T>;
  try {
    answer = await request();
  } catch {
    throw new RsvpFailure("errors:rsvp.failed", undefined, true);
  }
  const { data, error, response } = answer;
  if (data !== undefined) return data;
  if (response.status >= 500) throw new RsvpFailure("errors:rsvp.failed", undefined, true);
  const code = codeOf(error);
  const key = response.status === 404 && code === "ACTIVITY_NOT_FOUND" ? notFound : undefined;
  throw new RsvpFailure(key || (code && KEYS[code]) || "errors:rsvp.failed", code);
}

/** Where the join started, for offline RQ1 attribution (ADR 0014). Never logged. */
export interface JoinAttribution {
  source: JoinSource;
  impressionId?: string | null;
}

/**
 * Joins the activity, or its waitlist when it is full (the server decides). `version` is the
 * activity's; `key` is the attempt's idempotency key, reused only to retry the same attempt.
 */
export function joinActivity(
  activityId: string,
  version: number,
  key: string,
  attribution: JoinAttribution,
  invitation?: { token: string; checkSession: () => boolean },
): Promise<RsvpView> {
  return browserMutation((headers) => {
    if (invitation && !invitation.checkSession()) throw new RsvpFailure("errors:rsvp.denied");
    return send(
      () =>
        api.POST("/api/v1/activities/{activity_id}/rsvps", {
          headers,
          params: { path: { activity_id: activityId }, header: { "Idempotency-Key": key } },
          body: {
            version,
            source: attribution.source,
            impression_id: attribution.impressionId ?? null,
            invite_token: invitation?.token,
          },
        }),
      "errors:rsvp.joinUnavailable",
    );
  });
}

/** Takes the place a waitlist offer holds. `version` is the RSVP's; `key` as for a join. */
export function acceptOffer(rsvpId: string, version: number, key: string): Promise<RsvpView> {
  return browserMutation((headers) =>
    send(() =>
      api.POST("/api/v1/rsvps/{rsvp_id}/accept", {
        headers,
        params: { path: { rsvp_id: rsvpId }, header: { "Idempotency-Key": key } },
        body: { version },
      }),
    ),
  );
}

/** Leaves the activity or the waitlist, or declines an offer. `version` is the RSVP's. */
export function cancelRsvp(rsvpId: string, version: number): Promise<RsvpView> {
  return browserMutation((headers) =>
    send(() =>
      api.POST("/api/v1/rsvps/{rsvp_id}/cancel", {
        headers,
        params: { path: { rsvp_id: rsvpId } },
        body: { version },
      }),
    ),
  );
}
