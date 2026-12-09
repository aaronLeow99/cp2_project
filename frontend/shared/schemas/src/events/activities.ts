type ActivityStatus = "draft" | "published" | "cancelled" | "completed";
type RsvpStatus = "waitlisted" | "offered" | "confirmed" | "cancelled" | "expired" | "withdrawn";

interface Envelope {
  event_id: string;
  event_version: 1;
  activity_id: string;
  occurred_at: string;
}

interface StatePayload<Status> {
  activity_id: string;
  version: number;
  status: Status;
}

export type ActivityEvent = Envelope & (
  | { event_type: "activity.updated"; payload: StatePayload<Exclude<ActivityStatus, "cancelled">> }
  | { event_type: "activity.cancelled"; payload: StatePayload<"cancelled"> }
  | {
    event_type: "rsvp.updated";
    payload: StatePayload<RsvpStatus> & { rsvp_id: string; user_id: string; reason: string };
  }
);
