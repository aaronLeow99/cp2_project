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

export type RealtimeEvent =
  | ActivityEvent
  | (Envelope & { event_type: "activity.access_changed"; payload: { activity_id: string } })
  | (Envelope & {
      event_type: "chat.message_created";
      payload: { activity_id: string; message_id: string };
    })
  | (Envelope & {
      event_type: "chat.poll_updated";
      /** Counts only: the event never says who voted. */
      payload: {
        activity_id: string;
        message_id: string;
        revision: number;
        voters: number;
        options: { id: string; votes: number }[];
      };
    })
  | (Envelope & {
      event_type: "notification.created";
      /** Which row and whose, never its content: the client reads the list again. */
      payload: { activity_id: string; notification_id: string; user_id: string };
    });
