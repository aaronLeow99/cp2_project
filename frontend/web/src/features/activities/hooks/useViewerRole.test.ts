import { describe, expect, it } from "vitest";
import type { Schemas } from "../../../lib/api";
import { viewerOf } from "./useViewerRole";

const rsvp = (status: Schemas["ViewerRsvp"]["status"], offer_expires_at: string | null = null) => ({
  id: "rsvp-1",
  status,
  version: 3,
  queued_at: "2026-12-18T02:00:00Z",
  offer_expires_at,
});

describe("viewerOf", () => {
  it("passes the server's role, actions and reason through", () => {
    expect(
      viewerOf({
        viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: rsvp("confirmed") },
      }),
    ).toEqual({
      role: { kind: "host" },
      actions: ["manage"],
      joinBlocked: null,
      rsvp: rsvp("confirmed"),
      lastLevel: null,
    });
    expect(
      viewerOf({
        viewer: {
          role: "visitor",
          actions: [],
          join_blocked: "full",
          rsvp: null,
          last_level: "intermediate",
        },
      }),
    ).toMatchObject({ joinBlocked: "full", lastLevel: "intermediate" });
  });

  it("an offer carries its deadline from the RSVP", () => {
    const viewer = viewerOf({
      viewer: {
        role: "offered",
        actions: ["accept_offer", "decline_offer"],
        join_blocked: null,
        rsvp: rsvp("offered", "2026-12-19T10:30:00Z"),
      },
    });
    expect(viewer.role).toEqual({ kind: "offered", until: "2026-12-19T10:30:00Z" });
  });

  it("without a viewer (no session) is a visitor who may do nothing", () => {
    expect(viewerOf({ viewer: null })).toEqual({
      role: { kind: "visitor" },
      actions: [],
      joinBlocked: null,
      rsvp: null,
      lastLevel: null,
    });
  });
});
