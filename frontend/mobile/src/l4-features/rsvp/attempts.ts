// The rules of one join or accept attempt, after the web's features/rsvp/hooks/useRsvpAction.ts
// (T-W3.02). tests/mobile/rsvp-attempts.test.mjs covers them. Joining is never optimistic.
import { RsvpFailure } from "./failure";

export type Place = { status: string; offer_expires_at: string | null };

/** An offer the viewer can still accept: offered, and its deadline not passed on this clock. */
function openOffer(rsvp: Place): boolean {
  return rsvp.status === "offered" && rsvp.offer_expires_at !== null && Date.parse(rsvp.offer_expires_at) > Date.now();
}

/**
 * What the server holds now, said as the action's outcome. A join stands as confirmed, waitlisted or
 * an open offer; an accept only as confirmed. Anything else, or no RSVP, is "not in".
 */
export function heldPlace<T extends Place>(action: "join" | "accept", rsvp: T | null): T {
  if (rsvp?.status === "confirmed") return rsvp;
  if (rsvp && action === "join" && (rsvp.status === "waitlisted" || openOffer(rsvp))) return rsvp;
  if (rsvp?.status === "waitlisted") throw new RsvpFailure("errors:rsvp.stillWaitlisted");
  if (rsvp && openOffer(rsvp)) throw new RsvpFailure("errors:rsvp.offerOpen");
  throw new RsvpFailure("errors:rsvp.notIn");
}

/**
 * Keeps one idempotency key per attempt. The key is reused only when the attempt got no clear answer
 * (it may have been applied) and dropped after any clear answer. A reused key the server already saw
 * with another body is never resent with a new key: the earlier attempt may have joined, so only the
 * viewer's next press starts a new one. A retry that succeeds may replay an old answer, so the
 * viewer's own RSVP is read before saying anything.
 */
export class RsvpAttempts<T extends Place> {
  private readonly newKey: () => string;
  private readonly readOwn: () => Promise<T | null>;
  private readonly keys: Partial<Record<"join" | "accept", string>> = {};

  constructor(newKey: () => string, readOwn: () => Promise<T | null>) {
    this.newKey = newKey;
    this.readOwn = readOwn;
  }

  async run(action: "join" | "accept", send: (key: string) => Promise<T>): Promise<T> {
    const retry = this.keys[action] !== undefined;
    const key = (this.keys[action] ??= this.newKey());
    let result: T;
    try {
      result = await send(key);
      delete this.keys[action];
    } catch (cause) {
      if (cause instanceof RsvpFailure && cause.uncertain) throw cause;
      delete this.keys[action];
      const seen =
        cause instanceof RsvpFailure && (cause.code === "IDEMPOTENCY_CONFLICT" || (retry && cause.code === "VALIDATION_FAILED"));
      if (seen) throw new RsvpFailure("errors:rsvp.retryChanged", cause.code);
      throw cause;
    }
    return heldPlace(action, retry ? await this.readPlace() : result);
  }

  private async readPlace(): Promise<T | null> {
    try {
      return await this.readOwn();
    } catch {
      throw new RsvpFailure("errors:rsvp.checkPlace");
    }
  }
}

/** A join refused because of what the viewer already did: their place may already exist. */
const CONFLICTS = new Set(["IDEMPOTENCY_CONFLICT", "VALIDATION_FAILED", "RSVP_INVALID_TRANSITION", "STALE_ACTIVITY_VERSION"]);

const holdsPlace = (rsvp: Place) => rsvp.status === "confirmed" || rsvp.status === "waitlisted" || openOffer(rsvp);

/**
 * A join from an invitation. Once the viewer holds a place the invitation has done its work, so
 * `onPlace` ends its preview before anything is read again (the invitation may be used up by now).
 * After a refusal that an earlier join can cause, the viewer's own RSVP says whether there is a place.
 */
export async function joinFromInvite<T extends Place>(
  send: () => Promise<T>,
  readOwn: () => Promise<T | null>,
  onPlace: (joined: T | null, refusal?: unknown) => void,
): Promise<T> {
  try {
    const result = await send();
    if (holdsPlace(result)) onPlace(result);
    return result;
  } catch (cause) {
    if (!(cause instanceof RsvpFailure) || cause.uncertain || !CONFLICTS.has(cause.code ?? "")) throw cause;
    const current = await readOwn().catch(() => null);
    if (current && holdsPlace(current)) onPlace(null, cause);
    throw cause;
  }
}
