import { describe, expect, it } from "vitest";
import type { ChatMessage, ChatSummary } from "./api";
import {
  buildRows,
  dayKey,
  dayLabel,
  hasUnreadDot,
  isMuted,
  noticeText,
  type PendingMessage,
} from "./timeline";

const base = { activity_id: "a", client_message_id: null, system_code: null, system_params: null };
function text(id: string, user: string, at: string, body = "hi"): ChatMessage {
  return {
    ...base,
    id,
    user_id: user,
    kind: "text",
    body,
    created_at: at,
    sender_name: "Name",
    sender_is_organiser: false,
  };
}
function notice(
  id: string,
  code: string,
  at: string,
  params: Record<string, string> | null = null,
): ChatMessage {
  return {
    ...base,
    id,
    user_id: null,
    kind: "system",
    body: "",
    system_code: code,
    system_params: params,
    created_at: at,
    sender_name: null,
    sender_is_organiser: null,
  };
}

describe("dayKey", () => {
  it("uses Kuala Lumpur days, not the browser's", () => {
    // 23:30 UTC on the 17th is 07:30 on the 18th in Kuala Lumpur.
    expect(dayKey("2026-12-17T23:30:00Z")).toBe("2026-12-18");
    expect(dayKey("2026-12-17T15:59:00Z")).toBe("2026-12-17");
    expect(dayKey("2026-12-17T16:00:00Z")).toBe("2026-12-18");
  });
});

describe("buildRows", () => {
  it("heads each day, and shows a sender once per run of 5 minutes", () => {
    const rows = buildRows(
      [
        text("1", "u1", "2026-12-17T15:50:00Z"),
        text("2", "u1", "2026-12-17T15:52:00Z"),
        text("3", "u2", "2026-12-17T15:53:00Z"),
        text("4", "u2", "2026-12-17T16:10:00Z"),
        text("5", "u2", "2026-12-17T16:12:00Z"),
      ],
      [],
      "u1",
    );
    expect(rows.map((row) => [row.key, row.day !== null])).toEqual([
      ["1", true],
      ["2", false],
      ["3", false],
      ["4", true],
      ["5", false],
    ]);
    expect(rows.map((row) => row.kind === "text" && row.showSender)).toEqual([
      true,
      false,
      true,
      true,
      false,
    ]);
    expect(rows.map((row) => row.kind === "text" && row.own)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it("breaks a run at a notice and puts pending sends last, as the viewer's own", () => {
    const pending: PendingMessage[] = [
      { clientId: "c1", body: "sending", status: "sending", createdAt: "2026-12-17T15:56:00Z" },
    ];
    const rows = buildRows(
      [
        text("1", "u1", "2026-12-17T15:50:00Z"),
        notice("2", "cancelled", "2026-12-17T15:51:00Z"),
        text("3", "u1", "2026-12-17T15:52:00Z"),
      ],
      pending,
      "u1",
    );
    expect(rows.map((row) => row.kind)).toEqual(["text", "notice", "text", "text"]);
    expect(rows[2]).toMatchObject({ showSender: true });
    expect(rows[3]).toMatchObject({
      key: "pending:c1",
      pending: true,
      own: true,
      showSender: false,
    });
  });
});

describe("dayLabel", () => {
  const labels = { today: "Today", yesterday: "Yesterday" };
  const now = new Date("2026-12-18T10:00:00Z");
  it("names today and yesterday by Kuala Lumpur days", () => {
    expect(dayLabel("2026-12-18T02:00:00Z", now, "en", labels)).toBe("Today");
    expect(dayLabel("2026-12-17T20:00:00Z", now, "en", labels)).toBe("Today");
    expect(dayLabel("2026-12-17T15:00:00Z", now, "en", labels)).toBe("Yesterday");
    expect(dayLabel("2026-12-10T05:00:00Z", now, "en", labels)).not.toMatch(/Today|Yesterday/);
  });
});

describe("noticeText", () => {
  it("covers the four notices, with times in Malaysia time", () => {
    expect(noticeText(notice("1", "cancelled", "2026-12-18T00:00:00Z"), "en").key).toBe(
      "chat:notice.cancelled",
    );
    expect(noticeText(notice("1", "venue_changed", "2026-12-18T00:00:00Z"), "en").key).toBe(
      "chat:notice.venueChanged",
    );
    const time = noticeText(
      notice("1", "time_changed", "2026-12-18T00:00:00Z", {
        starts_at: "2026-12-20T10:00:00Z",
        ends_at: "2026-12-20T12:00:00Z",
      }),
      "en",
    );
    expect(time.key).toBe("chat:notice.timeChanged");
    expect(time.values.start).toBe("20 Dec 2026, 18:00");
    expect(time.values.end).toBe("20 Dec 2026, 20:00");
  });

  it("shows both names of a renamed item, or a generic line when one is missing", () => {
    expect(
      noticeText(
        notice("1", "gear_renamed", "2026-12-18T00:00:00Z", {
          from: "<b>Cooler</b>",
          to: "Ice box",
        }),
        "en",
      ),
    ).toEqual({ key: "chat:notice.gearRenamed", values: { from: "<b>Cooler</b>", to: "Ice box" } });
    expect(
      noticeText(notice("1", "gear_renamed", "2026-12-18T00:00:00Z", { to: "Ice box" }), "en").key,
    ).toBe("chat:notice.gearRenamedUnknown");
    expect(noticeText(notice("1", "gear_renamed", "2026-12-18T00:00:00Z"), "en").key).toBe(
      "chat:notice.gearRenamedUnknown",
    );
  });

  it("reads an unknown code as a generic update", () => {
    expect(noticeText(notice("1", "teams_ready", "2026-12-18T00:00:00Z"), "en").key).toBe(
      "chat:notice.other",
    );
  });
});

describe("hasUnreadDot", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const chat = (unread: number, muted: string | null): ChatSummary => ({
    activity_id: "a",
    public_slug: "slug",
    title: "t",
    last_message: null,
    unread_count: unread,
    last_read_message_id: null,
    joined_at: "2026-12-01T00:00:00Z",
    muted_until: muted,
    read_only: false,
  });
  it("counts unread chats that are not muted", () => {
    expect(hasUnreadDot([chat(0, null), chat(2, null)], now)).toBe(true);
    expect(hasUnreadDot([chat(0, null)], now)).toBe(false);
    expect(hasUnreadDot([chat(3, "2126-01-01T00:00:00Z")], now)).toBe(false);
    expect(hasUnreadDot([chat(3, "2026-12-18T09:00:00Z")], now)).toBe(true);
    expect(isMuted("2126-01-01T00:00:00Z", now)).toBe(true);
    expect(isMuted(null, now)).toBe(false);
  });
});
