import { matchLocale } from "@gatherx/i18n/metadata";
import { ChevronLeft, Info, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { Avatar } from "../../../components/ui/avatar";
import { Button } from "../../../components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../../components/ui/sheet";
import { Skeleton } from "../../../components/ui/skeleton";
import { notify } from "../../../components/ui/toast";
import { errorKey } from "../../../lib/errors";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDateTime } from "../../../lib/time";
import { useActivity } from "../../activities/api";
import { useChats } from "../api";
import { buildRows } from "../timeline";
import { useChatRoom } from "../useChatRoom";
import { useMediaQuery } from "../useMediaQuery";
import { Composer } from "./Composer";
import { InfoPanel } from "./InfoPanel";
import { MessageRow } from "./MessageRow";

/** Virtuoso counts down from here while older pages are added in front. */
const FIRST_INDEX = 1_000_000;

export function ChatRoom({ slug }: { slug: string }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const navigate = useNavigate();
  const activity = useActivity(slug);
  const chats = useChats();
  const summary = chats.data?.pages
    .flatMap((page) => page.items)
    .find((chat) => chat.public_slug === slug);
  const [atBottom, setAtBottom] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 1280px)");
  const list = useRef<VirtuosoHandle>(null);
  const room = useChatRoom(activity.data?.id, atBottom);
  const rows = useMemo(
    () => buildRows(room.messages, room.pending, room.viewerId),
    [room.messages, room.pending, room.viewerId],
  );
  const now = new Date();
  const title = activity.data?.title ?? summary?.title ?? "";
  const gone =
    activity.data === null ||
    (room.history.isError &&
      room.history.error instanceof Error &&
      room.history.error.message === "chat:room.gone");

  // A new message of the viewer's own scrolls the list down even when they had scrolled up.
  const ownCount = room.pending.length;
  useEffect(() => {
    if (ownCount > 0)
      list.current?.scrollToIndex({ index: "LAST", align: "end", behavior: "smooth" });
  }, [ownCount]);

  const send = useCallback(
    (body: string) => {
      room
        .send(body)
        .catch((cause) => notify("error", t(errorKey(cause, "errors:chat.sendFailed"))));
    },
    [room, t],
  );
  // A vote that fails is reported here, so a card only has to wait for it to finish.
  const vote = useCallback(
    (messageId: string, optionId: string | null) =>
      room
        .vote(messageId, optionId)
        .catch((cause) => notify("error", t(errorKey(cause, "errors:chat.voteFailed")))),
    [room, t],
  );
  const poll = useMemo(
    () => ({ readOnly: room.readOnly, onVote: vote, onExpire: () => void room.refresh() }),
    [room, vote],
  );
  const retry = useCallback(
    (clientId: string) => {
      room
        .retry(clientId)
        .catch((cause) => notify("error", t(errorKey(cause, "errors:chat.sendFailed"))));
    },
    [room, t],
  );

  if (gone) {
    return (
      <section className="flex min-w-0 flex-1 flex-col items-start justify-center gap-3 p-6">
        <p role="alert">{t("chat:room.gone")}</p>
        <Button asChild variant="outline">
          <Link to="/chat">{t("chat:room.goBack")}</Link>
        </Button>
      </section>
    );
  }

  const data = activity.data;
  const cancelled = data?.status === "cancelled";
  const price = data ? formatPrice(data.fee_minor_units, data.currency) : null;
  const info = data && (
    <InfoPanel
      activity={data}
      mutedUntil={summary?.muted_until ?? null}
      onLeft={() => void navigate("/chat")}
    />
  );

  return (
    <>
      <section
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg"
        aria-label={title || t("chat:room.conversation")}
      >
        <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3">
          <Button asChild variant="ghost" size="icon" className="md:hidden">
            <Link to="/chat" aria-label={t("chat:room.back")}>
              <ChevronLeft aria-hidden="true" />
            </Link>
          </Button>
          <Avatar name={title || "?"} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-display text-base font-bold">{title}</h1>
            {data && (
              <p className="truncate text-xs text-text-muted">
                {t("chat:room.members", { count: data.confirmed_count })}
                {" · "}
                {data.viewer?.role === "host"
                  ? t("chat:room.youHost")
                  : data.organiser_name
                    ? t("chat:room.hostedBy", { name: data.organiser_name })
                    : null}
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("chat:room.info")}
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((open) => !open)}
          >
            <Info aria-hidden="true" />
          </Button>
        </header>

        {data && (
          <p className="border-b border-border bg-surface-muted px-4 py-2 text-xs text-text-muted">
            <strong className="font-semibold text-text">
              {formatDateTime(data.starts_at, locale)}
            </strong>
            {" · "}
            {data.venue.name}
            {" · "}
            {price ?? t("activity:bar.free")}
          </p>
        )}

        <div className="min-h-0 flex-1" role="log" aria-label={t("chat:room.conversation")}>
          {room.history.isPending && (
            <div className="flex flex-col gap-3 p-4" aria-hidden="true">
              <Skeleton className="h-10 w-2/3 rounded-2xl" />
              <Skeleton className="ml-auto h-10 w-1/2 rounded-2xl" />
              <Skeleton className="h-10 w-3/5 rounded-2xl" />
            </div>
          )}
          {room.history.isError && !gone && (
            <div className="flex flex-col items-start gap-2 p-4">
              <p role="alert">{t(errorKey(room.history.error, "chat:room.failed"))}</p>
              <Button variant="outline" size="sm" onClick={() => void room.history.refetch()}>
                {t("common:retry")}
              </Button>
            </div>
          )}
          {room.history.isSuccess && (
            <Virtuoso
              key={slug}
              ref={list}
              style={{ height: "100%" }}
              data={rows}
              firstItemIndex={FIRST_INDEX - room.olderCount}
              initialTopMostItemIndex={{ index: "LAST", align: "end" }}
              followOutput={(bottom) => (bottom ? "smooth" : false)}
              atBottomStateChange={setAtBottom}
              atBottomThreshold={96}
              startReached={() => {
                if (room.history.hasNextPage && !room.history.isFetchingNextPage)
                  void room.history.fetchNextPage();
              }}
              computeItemKey={(_, row) => row.key}
              components={{
                Header: () =>
                  room.history.isFetchingNextPage ? (
                    <p
                      role="status"
                      className="flex items-center justify-center gap-2 py-3 text-xs text-text-muted"
                    >
                      <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />
                      {t("chat:room.loadingOlder")}
                    </p>
                  ) : !room.history.hasNextPage ? (
                    <p className="py-6 text-center text-sm text-text-muted">
                      {t("chat:room.start")}
                    </p>
                  ) : (
                    <div className="h-4" />
                  ),
              }}
              itemContent={(_, row) => (
                <MessageRow row={row} now={now} onRetry={retry} poll={poll} />
              )}
            />
          )}
        </div>

        {room.readOnly ? (
          <div className="border-t border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm text-text-muted">
            <p>{t("chat:room.readOnly")}</p>
            {cancelled && data?.cancellation_reason && (
              <p className="mt-1 break-words text-text">
                {t("chat:room.reason", { reason: data.cancellation_reason })}
              </p>
            )}
          </div>
        ) : (
          <Composer
            onSend={send}
            poll={data ? { startsAt: data.starts_at, onCreate: room.createPoll } : undefined}
          />
        )}
      </section>

      {wide ? (
        infoOpen && (
          <aside
            aria-label={t("chat:panel.title")}
            className="hidden w-80 shrink-0 overflow-y-auto border-l border-border bg-surface xl:block"
          >
            {info}
          </aside>
        )
      ) : (
        <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
          <SheetContent
            side="right"
            closeLabel={t("chat:panel.close")}
            className="gap-0 overflow-y-auto p-0"
          >
            <SheetTitle className="sr-only">{t("chat:panel.title")}</SheetTitle>
            <SheetDescription className="sr-only">{title}</SheetDescription>
            {info}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}
