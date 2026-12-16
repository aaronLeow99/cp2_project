import { describe, expect, it } from "vitest";
import { viewerRole } from "./useViewerRole";

const activity = { id: "activity-1", organiser_id: "host-1" };
const rsvp = (status: string, offer_expires_at: string | null = null) =>
  ({ status, offer_expires_at }) as Parameters<typeof viewerRole>[2];

describe("viewerRole", () => {
  it("is the host when the session user created the activity, whatever the RSVP", () => {
    expect(viewerRole(activity, "host-1", null)).toEqual({ kind: "host" });
    expect(viewerRole(activity, "host-1", rsvp("confirmed"))).toEqual({ kind: "host" });
  });

  it("follows the viewer's own RSVP", () => {
    expect(viewerRole(activity, "user-1", rsvp("confirmed"))).toEqual({ kind: "member" });
    expect(viewerRole(activity, "user-1", rsvp("waitlisted"))).toEqual({ kind: "waitlisted" });
    expect(viewerRole(activity, "user-1", rsvp("offered", "2026-12-19T10:30:00Z"))).toEqual({
      kind: "offered",
      until: "2026-12-19T10:30:00Z",
    });
  });

  it.each(["cancelled", "expired", "withdrawn"])("a %s RSVP is a visitor", (status) => {
    expect(viewerRole(activity, "user-1", rsvp(status))).toEqual({ kind: "visitor" });
  });

  it("is a visitor without an RSVP or a session", () => {
    expect(viewerRole(activity, "user-1", null)).toEqual({ kind: "visitor" });
    expect(viewerRole(activity, undefined, undefined)).toEqual({ kind: "visitor" });
  });
});
