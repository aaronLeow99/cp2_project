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

/**
 * Join, accept and leave for one activity page (T-W3.02). Never optimistic: the page shows the
 * server's answer after a refetch.
 * - Join and accept keep one idempotency key per attempt. It is reused only when the attempt got
 *   no clear answer (it may have been applied), and dropped after any clear answer.
 * - A key the server already saw with another body (`VALIDATION_FAILED`, or
 *   `IDEMPOTENCY_CONFLICT` for another level) starts a new attempt once, with a new key.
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
    const key = (attempts.current[action] ??= newKey());
    try {
      const result = await send(key);
      delete attempts.current[action];
      return result;
    } catch (cause) {
      if (cause instanceof RsvpFailure && cause.uncertain) throw cause;
      delete attempts.current[action];
      const reused =
        cause instanceof RsvpFailure &&
        (cause.code === "VALIDATION_FAILED" || cause.code === "IDEMPOTENCY_CONFLICT");
      if (!reused) throw cause;
      return send(newKey());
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
