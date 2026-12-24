import { matchLocale } from "@gatherx/i18n/metadata";
import { useEffect, useId, useState } from "react";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay, formatTime } from "../../../lib/time";
import type { ChatMessage } from "../api";

/** The longest wait setTimeout keeps (about 24.8 days); a later deadline sets no timer. */
const MAX_WAIT = 2 ** 31 - 1;
/** Reads of the room after a deadline passes, in case the server clock is a little behind. */
const MAX_REFRESHES = 5;

/**
 * A poll in the room (T-W4.05, ADR 0011): the question, a radio group of options with the count
 * as text and a bar behind it (the bar is only decoration), and what is left to do: withdraw, or
 * nothing once the poll has closed. Question and options are text nodes (INV-22). The result is
 * the server's: when the deadline passes the card asks the room to be read again instead of
 * trusting this device's clock.
 */
export function PollCard({
  message,
  readOnly,
  onVote,
  onExpire,
}: {
  message: ChatMessage;
  /** The chat is read-only (the activity ended or was cancelled): the poll can no longer change. */
  readOnly: boolean;
  /** Casts, changes or (null) withdraws the vote. It reports its own failure and never rejects. */
  onVote: (messageId: string, optionId: string | null) => Promise<void>;
  /** The deadline has passed: read the room again. */
  onExpire: () => void;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const groupName = useId();
  const questionId = useId();
  const [busy, setBusy] = useState(false);
  // The choice being saved shows at once; the answer (or the failure) settles it.
  const [saving, setSaving] = useState<string | null | undefined>(undefined);
  const [refreshes, setRefreshes] = useState(0);
  const poll = message.poll;
  const closesAt = poll?.closes_at ?? null;
  const open = poll !== null && poll !== undefined && !poll.closed && !readOnly;

  useEffect(() => {
    if (!open || !closesAt || refreshes >= MAX_REFRESHES) return;
    const wait = refreshes === 0 ? Math.max(0, Date.parse(closesAt) - Date.now()) + 1_000 : 3_000;
    if (wait > MAX_WAIT) return;
    const timer = window.setTimeout(() => {
      onExpire();
      setRefreshes((count) => count + 1);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [closesAt, onExpire, open, refreshes]);

  if (!poll) return null;
  const mine = saving !== undefined ? saving : poll.my_option_id;
  const deadline = !open
    ? t("chat:poll.closed")
    : closesAt
      ? t("chat:poll.closesAt", {
          when: `${formatDay(closesAt, locale)} ${formatTime(closesAt, locale)}`,
        })
      : null;

  async function choose(optionId: string | null) {
    if (busy || optionId === mine) return;
    setBusy(true);
    setSaving(optionId);
    try {
      await onVote(message.id, optionId);
    } finally {
      setSaving(undefined);
      setBusy(false);
    }
  }

  return (
    <div className="w-full rounded-xl border border-border bg-surface p-4 text-text">
      {/* The question and the options are text nodes: markup typed by a member shows as typed. */}
      <p id={questionId} className="font-semibold break-words whitespace-pre-wrap">
        {message.body}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={questionId}
        aria-busy={busy}
        className="mt-3 flex flex-col gap-2"
      >
        {poll.options.map((option) => {
          const checked = option.id === mine;
          const share = poll.voters > 0 ? Math.round((option.votes / poll.voters) * 100) : 0;
          return (
            <label
              key={option.id}
              className={cn(
                "relative flex min-h-12 items-center gap-3 overflow-hidden rounded-lg border px-3 py-2 text-body has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                checked ? "border-primary" : "border-border",
                open ? "cursor-pointer hover:border-text-muted" : "cursor-default",
              )}
            >
              {/* The bar repeats the number next to it, so a screen reader skips it. */}
              <span
                aria-hidden="true"
                className="progress-fill absolute inset-0 bg-primary-soft"
                style={{ transform: `scaleX(${share / 100})` }}
              />
              <input
                type="radio"
                name={groupName}
                checked={checked}
                disabled={!open}
                onChange={() => void choose(option.id)}
                className="relative size-5 shrink-0 accent-primary"
              />
              <span className="relative min-w-0 flex-1 break-words whitespace-pre-wrap">
                {option.label}
              </span>
              <span className="relative shrink-0 text-label font-semibold tabular-nums">
                {option.votes}
                <span className="sr-only"> {t("chat:poll.votesUnit")}</span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-small text-text-muted">
          {t("chat:poll.total", { count: poll.voters })}
          {" · "}
          {t("chat:poll.anonymous")}
        </p>
        {open && mine && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 px-3"
            aria-busy={busy}
            onClick={() => void choose(null)}
          >
            {t("chat:poll.withdraw")}
          </Button>
        )}
      </div>
      {deadline && <p className="mt-1 text-small text-text-muted">{deadline}</p>}
    </div>
  );
}
