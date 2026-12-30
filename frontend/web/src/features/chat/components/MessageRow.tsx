import { matchLocale } from "@gatherx/i18n/metadata";
import { TriangleAlert } from "lucide-react";
import { Avatar } from "../../../components/ui/avatar";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { PendingStar } from "../../../components/ui/pending-star";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { formatTime } from "../../../lib/time";
import type { ChatMessage } from "../api";
import { PollCard } from "./PollCard";
import {
  dayLabel,
  noticeText,
  type NoticeRow,
  type PendingMessage,
  type TextRow,
  type TimelineRow,
} from "../timeline";

/** The day heading above the first row of a Kuala Lumpur day. */
function DayHeading({ instant, now }: { instant: string; now: Date }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const label = dayLabel(instant, now, locale, {
    today: t("chat:room.today"),
    yesterday: t("chat:room.yesterday"),
  });
  return (
    <div className="flex justify-center py-3" role="separator" aria-label={label}>
      <span className="rounded-full bg-surface-muted px-3 py-1 text-small text-text-muted">
        {label}
      </span>
    </div>
  );
}

/** What a notice says, in the active language. The key is chosen by `noticeText`. */
export function useNoticeLine() {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  // `t` is typed per key; a notice picks its key at run time, so it is called through this type.
  const say = t as unknown as (key: string, values: Record<string, string>) => string;
  return (message: ChatMessage) => {
    const text = noticeText(message, locale);
    return say(text.key, text.values);
  };
}

function Notice({ row }: { row: NoticeRow }) {
  const line = useNoticeLine();
  return (
    // The same side margins as a message, so the box never touches the edge of a phone.
    <div className="my-2 px-4">
      <p className="mx-auto max-w-md rounded-xl border border-border bg-surface px-4 py-2 text-center text-body break-words text-text-muted">
        {line(row.message)}
      </p>
    </div>
  );
}

function isPending(message: ChatMessage | PendingMessage): message is PendingMessage {
  return "clientId" in message;
}

/** What a poll card needs from the room. */
export interface PollActions {
  readOnly: boolean;
  onVote: (messageId: string, optionId: string | null) => Promise<void>;
  onExpire: () => void;
}

function Bubble({
  row,
  onRetry,
  poll,
}: {
  row: TextRow;
  onRetry: (clientId: string) => void;
  poll: PollActions;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const message = row.message;
  const failed = isPending(message) && message.status === "failed";
  const sending = isPending(message) && message.status === "sending";
  const name = isPending(message) ? "" : (message.sender_name ?? t("chat:room.deletedUser"));
  const host = !isPending(message) && message.sender_is_organiser === true;
  const at = isPending(message) ? message.createdAt : message.created_at;
  const isPoll = !isPending(message) && message.kind === "poll";
  return (
    <div className={cn("flex gap-2 px-4 py-0.5", row.own ? "justify-end" : "justify-start")}>
      {!row.own && (
        <div className="w-8 shrink-0 pt-5">
          {row.showSender && <Avatar name={name} size="sm" />}
        </div>
      )}
      <div
        className={cn(
          "flex min-w-0 flex-col",
          isPoll ? "w-full max-w-[min(92%,24rem)]" : "max-w-[78%]",
          row.own ? "items-end" : "items-start",
        )}
      >
        {!row.own && row.showSender && (
          <p className="mb-1 flex items-center gap-2 text-small text-text-muted">
            <span className="font-semibold break-words text-text">{name}</span>
            {host && <Badge variant="primary">{t("chat:room.hostTag")}</Badge>}
          </p>
        )}
        {isPoll ? (
          <PollCard
            message={message as ChatMessage}
            readOnly={poll.readOnly}
            onVote={poll.onVote}
            onExpire={poll.onExpire}
          />
        ) : (
          /* The body is a text node: any markup a member types is shown as typed (INV-22). */
          <p
            className={cn(
              "rounded-xl px-4 py-2 text-body break-words whitespace-pre-wrap",
              row.own ? "bg-primary text-primary-fg" : "border border-border bg-surface text-text",
              sending && "opacity-60",
            )}
          >
            {message.body}
          </p>
        )}
        <p className="mt-1 flex items-center gap-2 text-small text-text-muted">
          {sending && (
            <>
              <PendingStar />
              <span>{t("chat:room.sending")}</span>
            </>
          )}
          {failed && (
            <>
              <TriangleAlert aria-hidden="true" className="size-3 text-danger" />
              <span className="text-danger">{t("chat:room.notSent")}</span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                data-not-sent-retry=""
                onClick={() => isPending(message) && onRetry(message.clientId)}
              >
                {t("chat:room.retry")}
              </Button>
            </>
          )}
          {!sending && !failed && <time dateTime={at}>{formatTime(at, locale)}</time>}
        </p>
      </div>
    </div>
  );
}

/** One row of the room: its day heading, then a message or a notice. */
export function MessageRow({
  row,
  now,
  onRetry,
  poll,
}: {
  row: TimelineRow;
  now: Date;
  onRetry: (clientId: string) => void;
  poll: PollActions;
}) {
  const instant =
    row.kind === "notice"
      ? row.message.created_at
      : isPending(row.message)
        ? row.message.createdAt
        : row.message.created_at;
  return (
    // flow-root: a notice's vertical margin stays inside the row, so the list measures its height.
    <div className="flow-root">
      {row.day && <DayHeading instant={instant} now={now} />}
      {row.kind === "notice" ? (
        <Notice row={row} />
      ) : (
        <Bubble row={row} onRetry={onRetry} poll={poll} />
      )}
    </div>
  );
}
