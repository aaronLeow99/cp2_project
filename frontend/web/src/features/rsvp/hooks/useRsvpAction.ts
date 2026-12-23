import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { useSession } from "../../auth/api";
import { isCurrentAccount, privateKey } from "../../auth/session-cache";
import type { Schemas } from "../../../lib/api";
import type { RsvpLevel } from "../../activities/activity-facts";
import {
  acceptOffer,
  cancelRsvp,
  changeLevel,
  joinActivity,
  readOwnRsvp,
  RsvpFailure,
  type JoinAttribution,
  type RsvpView,
} from "../api";

/** join covers the waitlist too (the server queues the viewer when the activity is full). */
export type RsvpAction = "join" | "accept" | "leave";
/** An action with the participant's level, for a join where the category asks for one. */
export type RsvpRequest = RsvpAction | { action: "join"; level: RsvpLevel | null };

type Activity = Pick<Schemas["ActivityView"], "id" | "version">;
type Rsvp = Pick<Schemas["ViewerRsvp"], "id" | "version">;

/** Every cached query a join, accept or leave can change: activities, lists and RSVPs. */
const AFFECTED = [["activity"], ["activities"], ["rsvps"]] as const;

/** An offer the viewer can still accept: offered, and its deadline not passed on this clock. */
function openOffer(rsvp: RsvpView) {
  return (
    rsvp.status === "offered" &&
    rsvp.offer_expires_at !== null &&
    Date.parse(rsvp.offer_expires_at) > Date.now()
  );
}

/**
 * What the server holds now, said as the action's outcome (owner, 2026-12-23). A join stands as
 * confirmed, waitlisted or an open offer; an accept only as confirmed. An offer past its deadline
 * is no place, even before the server has expired it. Anything else, or no RSVP, is "not in".
 */
export function heldPlace(action: "join" | "accept", rsvp: RsvpView | null): RsvpView {
  if (rsvp?.status === "confirmed") return rsvp;
  if (rsvp && action === "join" && (rsvp.status === "waitlisted" || openOffer(rsvp))) return rsvp;
  if (rsvp?.status === "waitlisted") throw new RsvpFailure("errors:rsvp.stillWaitlisted");
  if (rsvp && openOffer(rsvp)) throw new RsvpFailure("errors:rsvp.offerOpen");
  throw new RsvpFailure("errors:rsvp.notIn");
}

/**
 * Join, accept and leave for one activity page (T-W3.02). Never optimistic: the page shows the
 * server's answer after a refetch.
 * - Join and accept keep one idempotency key per attempt. It is reused only when the attempt got
 *   no clear answer (it may have been applied), and dropped after any clear answer.
 * - A reused key the server already saw with another body (`VALIDATION_FAILED`, or
 *   `IDEMPOTENCY_CONFLICT` for another level) is never resent with a new key: the earlier
 *   attempt may have joined, and the viewer may have left since in another tab. The refetch
 *   shows the real place and level (Change level changes it); only the viewer's next press
 *   starts a new attempt, whose key is kept until a clear answer (owner, 2026-12-23).
 * - A retry with a kept key that succeeds may replay an old answer (the viewer may have left
 *   since in another tab), so the viewer's own RSVP is read before saying anything, and the
 *   answer is what it holds now (`heldPlace`); a failed read asks to check (owner, 2026-12-23).
 * - Afterwards, success or not, the activity, the lists and the viewer's RSVPs are refetched.
 */
export function useRsvpAction(
  activity: Activity,
  rsvp: Rsvp | null,
  attribution: JoinAttribution,
  newKey: () => string = () => crypto.randomUUID(),
  inviteToken?: string,
) {
  const account = useSession().data?.id;
  const queryClient = useQueryClient();
  const attempts = useRef<Partial<Record<"join" | "accept", string>>>({});

  const keyed = async (
    action: "join" | "accept",
    send: (key: string) => Promise<RsvpView>,
  ): Promise<RsvpView> => {
    const retry = attempts.current[action] !== undefined;
    const key = (attempts.current[action] ??= newKey());
    let result: RsvpView;
    try {
      result = await send(key);
      delete attempts.current[action];
    } catch (cause) {
      if (cause instanceof RsvpFailure && cause.uncertain) throw cause;
      delete attempts.current[action];
      const seen =
        cause instanceof RsvpFailure &&
        (cause.code === "IDEMPOTENCY_CONFLICT" || (retry && cause.code === "VALIDATION_FAILED"));
      if (seen) throw new RsvpFailure("errors:rsvp.retryChanged", cause.code);
      throw cause;
    }
    if (!retry) return heldPlace(action, result);
    return heldPlace(action, await readPlace());
  };

  const readPlace = async (code?: string) => {
    try {
      return await readOwnRsvp(activity.id);
    } catch {
      throw new RsvpFailure("errors:rsvp.checkPlace", code);
    }
  };

  /** Refetches everything an action may have changed (also used when an offer runs out). */
  const refresh = () =>
    Promise.all(
      AFFECTED.map((queryKey) =>
        queryClient.invalidateQueries({ queryKey: privateKey(account, ...queryKey) }),
      ),
    );

  const mutation = useMutation({
    mutationFn: (request: RsvpRequest): Promise<RsvpView> => {
      const action = typeof request === "string" ? request : request.action;
      const level = typeof request === "string" ? null : request.level;
      if (action === "join")
        return keyed("join", (key) =>
          joinActivity(
            activity.id,
            activity.version,
            key,
            attribution,
            inviteToken
              ? {
                  token: inviteToken,
                  checkSession: () => isCurrentAccount(queryClient, account),
                }
              : undefined,
            level,
          ),
        );
      if (!rsvp) return Promise.reject(new RsvpFailure("errors:rsvp.changed"));
      if (action === "accept")
        return keyed("accept", (key) => acceptOffer(rsvp.id, rsvp.version, key));
      return cancelRsvp(rsvp.id, rsvp.version);
    },
    onSettled: refresh,
  });
  /** The participant's own level, changed until the start; no idempotency key is needed. */
  const level = useMutation({
    mutationFn: (next: RsvpLevel): Promise<RsvpView> =>
      rsvp ? changeLevel(rsvp.id, next) : Promise.reject(new RsvpFailure("errors:rsvp.changed")),
    onSettled: refresh,
  });
  return { mutation, level, refresh };
}
