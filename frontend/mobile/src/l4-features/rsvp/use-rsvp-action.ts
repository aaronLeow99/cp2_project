import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { RsvpLevel } from "../../lib/activity-facts";
import type { Activity } from "../../lib/models";
import { newId } from "../../lib/uuid";
import type { ViewerRsvp } from "../../lib/viewer";
import { acceptOffer, cancelRsvp, changeLevel, joinActivity, readOwnRsvp, type RsvpView } from "./api";
import { joinFromInvite, RsvpAttempts } from "./attempts";
import type { JoinAttribution } from "./attribution";
import { RsvpFailure } from "./failure";

/** join covers the waitlist too (the server queues the viewer when the activity is full). */
export type RsvpRequest = { action: "join"; level: RsvpLevel | null } | { action: "accept" } | { action: "leave" };

/** Every cached query a join, accept or leave can change. */
const AFFECTED = [["activity"], ["activities"], ["rsvps"], ["invite-preview"], ["risk"], ["teams"]] as const;

/** A join from an invitation: `onPlace` ends the preview (see `joinFromInvite`). */
export type InviteJoin = { token: string; onPlace: (joined: RsvpView | null, refusal?: unknown) => void };

/**
 * Join, accept and leave for one activity screen, after the web's useRsvpAction. The screen shows the
 * server's answer after a refetch; `attempts.ts` holds the idempotency rules.
 */
export function useRsvpAction(activity: Pick<Activity, "id" | "version">, rsvp: Pick<ViewerRsvp, "id" | "version"> | null, attribution: JoinAttribution, invite?: InviteJoin) {
  const client = useQueryClient();
  const [attempts] = useState(() => new RsvpAttempts<RsvpView>(newId, () => readOwnRsvp(activity.id)));

  /** Refetches everything an action may have changed (also used when an offer runs out). */
  const refresh = () => Promise.all(AFFECTED.map((queryKey) => client.invalidateQueries({ queryKey })));

  const mutation = useMutation({
    mutationFn: (request: RsvpRequest): Promise<RsvpView> => {
      if (request.action === "join") {
        const join = () => attempts.run("join", (key) => joinActivity(activity.id, activity.version, key, attribution, request.level, invite?.token));
        return invite ? joinFromInvite(join, () => readOwnRsvp(activity.id), invite.onPlace) : join();
      }
      if (!rsvp) return Promise.reject(new RsvpFailure("errors:rsvp.changed"));
      if (request.action === "accept") return attempts.run("accept", (key) => acceptOffer(rsvp.id, rsvp.version, key));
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
