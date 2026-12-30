// The rules of a chat room's timeline and polls: a copy of the web's features/chat/timeline.ts
// (tests/mobile/chat-timeline.test.mjs compares the two). No React Native APIs here.
import type { Locale } from "@gatherx/i18n/metadata";
import { APP_TIME_ZONE, formatDate, formatDateTime } from "@gatherx/i18n/time";

import { isActivityLevel } from "../../lib/activity-facts";
import type { TranslationKey } from "../../lib/errors";
import type { PollDeadline } from "../../lib/schemas";
import type { ChatMessage, ChatPoll, ChatSummary } from "./models";

/** A message the viewer sent that the server has not confirmed yet. */
export interface PendingMessage {
  /** The `client_message_id`: the same one is sent again on Retry, so the server replays it. */
  clientId: string;
  body: string;
  status: "sending" | "failed";
  createdAt: string;
}

export interface TextRow {
  kind: "text";
  key: string;
  message: ChatMessage | PendingMessage;
  own: boolean;
  pending: boolean;
  /** The sender's name line shows only at the start of a run of messages from one person. */
  showSender: boolean;
  /** The day heading before this row, when it is the first of its day. */
  day: string | null;
}

export interface NoticeRow {
  kind: "notice";
  key: string;
  message: ChatMessage;
  day: string | null;
}

export type TimelineRow = TextRow | NoticeRow;

/** The Kuala Lumpur calendar day of an instant, "2026-12-18". */
export function dayKey(value: string | Date, zone = APP_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

const RUN_MS = 5 * 60_000;

function isPending(message: ChatMessage | PendingMessage): message is PendingMessage {
  return "clientId" in message;
}

/**
 * The rows of a room: history, then the viewer's pending sends. A day heading precedes the first
 * row of each Kuala Lumpur day; a run of messages by the same person within 5 minutes shows the
 * sender once. A notice breaks a run. The server's order is kept.
 */
export function buildRows(
  messages: readonly ChatMessage[],
  pending: readonly PendingMessage[],
  viewerId: string | undefined,
  zone = APP_TIME_ZONE,
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let lastDay: string | null = null;
  let previous: { sender: string | null; at: number } | null = null;
  const all: (ChatMessage | PendingMessage)[] = [...messages, ...pending];
  for (const message of all) {
    const createdAt = isPending(message) ? message.createdAt : message.created_at;
    const day = dayKey(createdAt, zone);
    const heading = day === lastDay ? null : createdAt;
    lastDay = day;
    if (!isPending(message) && message.kind === "system") {
      rows.push({ kind: "notice", key: message.id, message, day: heading });
      previous = null;
      continue;
    }
    const sender = isPending(message) ? (viewerId ?? null) : message.user_id;
    const at = Date.parse(createdAt);
    const sameRun =
      previous !== null &&
      heading === null &&
      previous.sender === sender &&
      at - previous.at < RUN_MS;
    previous = { sender, at };
    rows.push({
      kind: "text",
      key: isPending(message) ? `pending:${message.clientId}` : message.id,
      message,
      own: sender !== null && sender === viewerId,
      pending: isPending(message),
      showSender: !sameRun,
      day: heading,
    });
  }
  return rows;
}

/** "Today", "Yesterday" or the date, by Kuala Lumpur days; `instant` is any time within the day. */
export function dayLabel(
  instant: string,
  now: Date,
  locale: Locale,
  labels: { today: string; yesterday: string },
  zone = APP_TIME_ZONE,
): string {
  const day = dayKey(instant, zone);
  if (day === dayKey(now, zone)) return labels.today;
  if (day === dayKey(new Date(now.getTime() - 86_400_000), zone)) return labels.yesterday;
  return formatDate(instant, locale, zone);
}

export interface NoticeText {
  key: TranslationKey;
  values: Record<string, string>;
}

/**
 * What a system notice says. All values are plain strings from the server, shown as text. An
 * unknown code (a later notice type) reads as a generic update instead of failing.
 */
export function noticeText(message: ChatMessage, locale: Locale, zone = APP_TIME_ZONE): NoticeText {
  const params = message.system_params ?? {};
  switch (message.system_code) {
    case "cancelled":
      return { key: "chat:notice.cancelled", values: {} };
    case "time_changed":
      return {
        key: "chat:notice.timeChanged",
        values: {
          start: params.starts_at ? formatDateTime(params.starts_at, locale, zone) : "",
          end: params.ends_at ? formatDateTime(params.ends_at, locale, zone) : "",
        },
      };
    case "venue_changed":
      return { key: "chat:notice.venueChanged", values: {} };
    case "teams_confirmed":
      return { key: "chat:notice.teamsConfirmed", values: {} };
    case "gear_renamed":
      return params.from && params.to
        ? { key: "chat:notice.gearRenamed", values: { from: params.from, to: params.to } }
        : { key: "chat:notice.gearRenamedUnknown", values: {} };
    case "level_changed":
      // The activity's new level; a value this build does not know reads as a generic update.
      return isActivityLevel(params.level)
        ? { key: `chat:notice.levelChanged.${params.level}`, values: {} }
        : { key: "chat:notice.other", values: {} };
    default:
      return { key: "chat:notice.other", values: {} };
  }
}

/** The one-line preview of a conversation: the sender and text, or what the notice says. */
export type Preview =
  | { kind: "notice"; notice: ChatMessage }
  | { kind: "poll"; question: string }
  | { kind: "text"; text: string; own: boolean; sender: string | null };

export function previewParts(summary: ChatSummary, viewerId: string | undefined): Preview | null {
  const last = summary.last_message;
  if (!last) return null;
  if (last.kind === "system") return { kind: "notice", notice: last };
  if (last.kind === "poll") return { kind: "poll", question: last.body };
  return {
    kind: "text",
    text: last.body,
    own: last.user_id !== null && last.user_id === viewerId,
    sender: last.sender_name ?? null,
  };
}

/** Whether the nav shows its dot: an unmuted conversation with unread messages. */
export function hasUnreadDot(chats: readonly ChatSummary[], now: Date): boolean {
  return chats.some(
    (chat) =>
      chat.unread_count > 0 &&
      (chat.muted_until === null || Date.parse(chat.muted_until) <= now.getTime()),
  );
}

/** Until when "Mute" mutes: far enough that it reads as "until I turn it back on". */
export function mutedForever(now: Date): string {
  return new Date(now.getTime() + 100 * 365 * 86_400_000).toISOString();
}

export function isMuted(mutedUntil: string | null, now: Date): boolean {
  return mutedUntil !== null && Date.parse(mutedUntil) > now.getTime();
}

/** The server refuses a deadline less than 5 minutes ahead; the form keeps a minute of margin. */
const POLL_MIN_AHEAD_MS = 6 * 60_000;

/** The deadline presets the form offers: "before the activity starts" only while it is ahead. */
export function pollDeadlines(startsAt: string, now: Date): PollDeadline[] {
  const presets: PollDeadline[] = ["none", "hour", "day"];
  return Date.parse(startsAt) - now.getTime() >= POLL_MIN_AHEAD_MS
    ? [...presets, "start"]
    : presets;
}

/** The absolute `closes_at` of a preset (UTC ISO), or null for no deadline. */
export function pollClosesAt(preset: PollDeadline, now: Date, startsAt: string): string | null {
  switch (preset) {
    case "hour":
      return new Date(now.getTime() + 3_600_000).toISOString();
    case "day":
      return new Date(now.getTime() + 86_400_000).toISOString();
    case "start":
      return new Date(startsAt).toISOString();
    default:
      return null;
  }
}

/** A `chat.poll_updated` event: the counts of one poll and its revision. Never who voted. */
export interface PollEvent {
  messageId: string;
  revision: number;
  voters: number;
  options: { id: string; votes: number }[];
}

/** The event in a socket payload, or null when the payload does not have the expected shape. */
export function pollEvent(payload: unknown): PollEvent | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { message_id, revision, voters, options } = payload as Record<string, unknown>;
  if (
    typeof message_id !== "string" ||
    typeof revision !== "number" ||
    typeof voters !== "number" ||
    !Array.isArray(options)
  )
    return null;
  const counts: PollEvent["options"] = [];
  for (const option of options as unknown[]) {
    if (typeof option !== "object" || option === null) return null;
    const { id, votes } = option as Record<string, unknown>;
    if (typeof id !== "string" || typeof votes !== "number") return null;
    counts.push({ id, votes });
  }
  return { messageId: message_id, revision, voters, options: counts };
}

/**
 * The poll with an event's counts, unless the event is not newer than the revision held. The
 * viewer's own choice is not in an event, so it stays as held (a vote dropped for a lost seat shows
 * on the next fetch, which the access-changed event triggers).
 */
export function applyPollEvent(poll: ChatPoll, event: PollEvent): ChatPoll {
  if (event.revision <= poll.revision) return poll;
  const votes = new Map(event.options.map((option) => [option.id, option.votes]));
  return {
    ...poll,
    revision: event.revision,
    voters: event.voters,
    options: poll.options.map((option) => ({
      ...option,
      votes: votes.get(option.id) ?? option.votes,
    })),
  };
}

/**
 * The poll after the viewer's own vote answered. The answer is the truth about the viewer's own
 * choice, but its counts count only when they are not older than the ones held (an event for a
 * later vote may have arrived first).
 */
export function mergePoll(held: ChatPoll | null | undefined, answer: ChatPoll): ChatPoll {
  if (!held || answer.revision >= held.revision) return answer;
  return { ...held, my_option_id: answer.my_option_id, closed: held.closed || answer.closed };
}
