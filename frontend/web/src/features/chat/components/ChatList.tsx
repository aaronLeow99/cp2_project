import { matchLocale } from "@gatherx/i18n/metadata";
import { BellOff, MessageCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Skeleton } from "../../../components/ui/skeleton";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay, formatTime } from "../../../lib/time";
import { useSession } from "../../auth/api";
import { useChats, type ChatSummary } from "../api";
import { dayKey, isMuted, previewParts } from "../timeline";
import { useNoticeLine } from "./MessageRow";

function Preview({ chat, viewerId }: { chat: ChatSummary; viewerId: string | undefined }) {
  const { t } = useAppTranslation();
  const line = useNoticeLine();
  const parts = previewParts(chat, viewerId);
  if (!parts) return <>{t("chat:list.ready")}</>;
  if (parts.kind === "notice") return <>{line(parts.notice)}</>;
  if (parts.kind === "poll") return <>{t("chat:list.poll", { question: parts.question })}</>;
  const who = parts.own ? t("chat:list.you") : (parts.sender ?? t("chat:room.deletedUser"));
  return (
    <>
      {who}: {parts.text}
    </>
  );
}

function ChatRowItem({
  chat,
  active,
  viewerId,
}: {
  chat: ChatSummary;
  active: boolean;
  viewerId: string | undefined;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const at = chat.last_message?.created_at ?? chat.joined_at;
  const today = dayKey(at) === dayKey(new Date());
  const muted = isMuted(chat.muted_until, new Date());
  const unread = chat.unread_count;
  return (
    <Link
      to={`/chat/${chat.public_slug}`}
      aria-current={active ? "page" : undefined}
      className={cn(
        "pressable flex min-h-16 items-center gap-3 rounded-xl p-3 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        active && "bg-glass-fill-selected hover:bg-glass-fill-selected",
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-sm font-semibold"
      >
        {Array.from(chat.title)[0]?.toLocaleUpperCase()}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2">
          <strong
            className={cn("min-w-0 flex-1 truncate text-sm", unread > 0 && !muted && "font-bold")}
          >
            {chat.title}
          </strong>
          <time
            dateTime={at}
            className={cn("shrink-0 text-xs", active ? "text-text" : "text-text-muted")}
          >
            {today ? formatTime(at, locale) : formatDay(at, locale)}
          </time>
        </span>
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-xs",
              active ? "text-text" : "text-text-muted",
            )}
          >
            <Preview chat={chat} viewerId={viewerId} />
          </span>
          {muted && (
            <BellOff
              aria-label={t("chat:list.muted")}
              role="img"
              className={cn("size-3.5 shrink-0", active ? "text-text" : "text-text-muted")}
            />
          )}
          {unread > 0 && (
            <Badge
              variant={muted ? "count-quiet" : "count"}
              // The control border and the muted text are too faint on the selected layer.
              className={cn(muted && active && "border-text-muted text-text")}
              aria-label={t("chat:list.unread", { count: unread })}
            >
              {unread > 99 ? "99+" : unread}
            </Badge>
          )}
        </span>
      </span>
    </Link>
  );
}

/** The conversation list: search by title over what is loaded, then the rows. */
export function ChatList({ activeSlug }: { activeSlug: string | undefined }) {
  const { t } = useAppTranslation();
  const viewerId = useSession().data?.id;
  const chats = useChats();
  const [query, setQuery] = useState("");
  const all = useMemo(() => chats.data?.pages.flatMap((page) => page.items) ?? [], [chats.data]);
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? all.filter((chat) => chat.title.toLocaleLowerCase().includes(needle)) : all;
  }, [all, query]);

  return (
    <aside
      aria-label={t("chat:list.title")}
      className={cn(
        "flex min-h-0 w-full shrink-0 flex-col border-border bg-surface md:w-72 md:border-r",
        activeSlug ? "max-md:hidden" : undefined,
      )}
    >
      <div className="flex flex-col gap-3 p-4 pb-2">
        <h1 className="font-display text-xl font-bold">{t("chat:list.title")}</h1>
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("chat:list.search")}
          aria-label={t("chat:list.search")}
          className="rounded-full"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
        {chats.isPending && (
          <div className="flex flex-col gap-2 p-2" aria-hidden="true">
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-14 rounded-xl" />
          </div>
        )}
        {chats.isError && (
          <div className="flex flex-col items-start gap-2 p-3">
            <p role="alert">{t(errorKey(chats.error, "chat:list.failed"))}</p>
            <Button variant="outline" size="sm" onClick={() => void chats.refetch()}>
              {t("common:retry")}
            </Button>
          </div>
        )}
        {chats.isSuccess && all.length === 0 && (
          <div className="flex flex-col items-center gap-3 p-6 text-center">
            <MessageCircle aria-hidden="true" className="size-10 text-text-muted" />
            <h2 className="font-display text-lg font-bold">{t("chat:list.empty.title")}</h2>
            <p className="text-sm text-text-muted">{t("chat:list.empty.body")}</p>
            <Button asChild>
              <Link to="/explore">{t("chat:list.empty.cta")}</Link>
            </Button>
          </div>
        )}
        {chats.isSuccess && all.length > 0 && shown.length === 0 && (
          <p className="p-3 text-sm text-text-muted">{t("chat:list.noMatch")}</p>
        )}
        {shown.map((chat) => (
          <ChatRowItem
            key={chat.activity_id}
            chat={chat}
            active={chat.public_slug === activeSlug}
            viewerId={viewerId}
          />
        ))}
        {chats.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            disabled={chats.isFetchingNextPage}
            onClick={() => void chats.fetchNextPage()}
          >
            {t("chat:list.more")}
          </Button>
        )}
      </div>
    </aside>
  );
}
