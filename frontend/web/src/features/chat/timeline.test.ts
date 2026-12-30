import { describe, expect, it } from "vitest";
import type { ChatMessage, ChatPoll, ChatSummary } from "./api";
import {
  applyPollEvent,
  buildRows,
  dayKey,
  dayLabel,
  hasUnreadDot,
  isMuted,
  mergePoll,
  noticeText,
  pollClosesAt,
  pollDeadlines,
  pollEvent,
  previewParts,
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

  it("names the activity's new level, and reads an unknown level as a generic update", () => {
    for (const level of ["all_levels", "beginner", "intermediate", "advanced"]) {
      expect(
        noticeText(notice("1", "level_changed", "2026-12-18T00:00:00Z", { level }), "en"),
      ).toEqual({ key: `chat:notice.levelChanged.${level}`, values: {} });
    }
    for (const params of [{ level: "expert" }, {}] as Record<string, string>[]) {
      expect(
        noticeText(notice("1", "level_changed", "2026-12-18T00:00:00Z", params), "en").key,
      ).toBe("chat:notice.other");
    }
  });

  it("says that the host set the teams", () => {
    expect(noticeText(notice("1", "teams_confirmed", "2026-12-18T00:00:00Z"), "en")).toEqual({
      key: "chat:notice.teamsConfirmed",
      values: {},
    });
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

const poll: ChatPoll = {
  options: [
    { id: "a", label: "Tea", votes: 2 },
    { id: "b", label: "Kopi", votes: 1 },
  ],
  voters: 3,
  closes_at: null,
  closed: false,
  my_option_id: "a",
  revision: 4,
};

describe("polls in the timeline", () => {
  it("keeps a poll as a row of its own sender, not a notice", () => {
    const message: ChatMessage = {
      ...text("p", "u1", "2026-12-17T10:00:00Z", "Tea?"),
      kind: "poll",
      poll,
    };
    const [row] = buildRows([message], [], "u2");
    expect(row).toMatchObject({ kind: "text", own: false });
  });

  it("previews the question of a poll, even a markup-looking one, as text", () => {
    const message: ChatMessage = {
      ...text("p", "u1", "2026-12-17T10:00:00Z", "<b>Tea?</b>"),
      kind: "poll",
      poll,
    };
    const summary = { last_message: message } as ChatSummary;
    expect(previewParts(summary, "u2")).toEqual({ kind: "poll", question: "<b>Tea?</b>" });
  });
});

describe("poll deadlines", () => {
  const now = new Date("2026-12-18T10:00:00Z");

  it("offers 'before the activity starts' only while it is ahead by more than the minimum", () => {
    expect(pollDeadlines("2026-12-18T12:00:00Z", now)).toEqual(["none", "hour", "day", "start"]);
    expect(pollDeadlines("2026-12-18T10:05:00Z", now)).toEqual(["none", "hour", "day"]);
    expect(pollDeadlines("2026-12-18T09:00:00Z", now)).toEqual(["none", "hour", "day"]);
  });

  it("turns a preset into one absolute UTC instant", () => {
    const starts = "2026-12-20T10:00:00Z";
    expect(pollClosesAt("none", now, starts)).toBeNull();
    expect(pollClosesAt("hour", now, starts)).toBe("2026-12-18T11:00:00.000Z");
    expect(pollClosesAt("day", now, starts)).toBe("2026-12-19T10:00:00.000Z");
    expect(pollClosesAt("start", now, starts)).toBe("2026-12-20T10:00:00.000Z");
  });
});

describe("poll events", () => {
  const event = {
    activity_id: "x",
    message_id: "p",
    revision: 5,
    voters: 2,
    options: [
      { id: "a", votes: 1 },
      { id: "b", votes: 1 },
    ],
  };

  it("reads only a well-formed payload", () => {
    expect(pollEvent(event)).toEqual({
      messageId: "p",
      revision: 5,
      voters: 2,
      options: event.options,
    });
    expect(pollEvent(null)).toBeNull();
    expect(pollEvent({ ...event, revision: "5" })).toBeNull();
    expect(pollEvent({ ...event, options: [{ id: "a" }] })).toBeNull();
    expect(pollEvent({ ...event, options: "none" })).toBeNull();
  });

  it("applies counts when newer and keeps the viewer's own choice", () => {
    const next = applyPollEvent(poll, pollEvent(event)!);
    expect(next).toMatchObject({ revision: 5, voters: 2, my_option_id: "a" });
    expect(next.options.map((option) => option.votes)).toEqual([1, 1]);
  });

  it("ignores an event that is not newer than the poll held", () => {
    expect(applyPollEvent(poll, pollEvent({ ...event, revision: 4 })!)).toBe(poll);
    expect(applyPollEvent(poll, pollEvent({ ...event, revision: 3 })!)).toBe(poll);
  });

  it("takes the viewer's own answer, and its counts only when not older", () => {
    const answer = { ...poll, revision: 6, my_option_id: "b" };
    expect(mergePoll(poll, answer)).toBe(answer);
    expect(mergePoll(undefined, answer)).toBe(answer);
    const held = { ...poll, revision: 8 };
    expect(mergePoll(held, answer)).toEqual({ ...held, my_option_id: "b" });
  });
});
