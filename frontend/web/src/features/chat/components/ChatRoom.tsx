import { matchLocale } from "@gatherx/i18n/metadata";
import { ArrowDown, ChevronLeft, Info } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { useOverlay } from "../../../lib/overlay-history";
import { Waiting } from "../../../components/common/Waiting";
import { Avatar } from "../../../components/ui/avatar";
import { Button } from "../../../components/ui/button";
import { PendingStar } from "../../../components/ui/pending-star";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../../components/ui/sheet";
import { Skeleton } from "../../../components/ui/skeleton";
import { notify } from "../../../components/ui/toast";
import { errorKey } from "../../../lib/errors";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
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
const INFO = ["open", "info"] as const;

export function ChatRoom({ slug }: { slug: string }) {
  const { t, i18n } = useAppTranslation();
  const person = usePersonName();
  const locale = matchLocale([i18n.language]);
  const navigate = useNavigate();
  const activity = useActivity(slug);
  const chats = useChats();
  const summary = chats.data?.pages
    .flatMap((page) => page.items)
    .find((chat) => chat.public_slug === slug);
  const [atBottom, setAtBottom] = useState(true);
  const wide = useMediaQuery("(min-width: 1280px)");
  // Beside the messages where there is room for it, otherwise a sheet over them.
  const sheet = useOverlay({ param: INFO });
  const [beside, setBeside] = useState(false);
  const infoOpen = sheet.open || (wide && beside);
  function toggleInfo() {
    if (sheet.open) sheet.close();
    else if (wide) setBeside(!beside);
    else sheet.show();
  }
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

  // Following: the viewer's own newest message stays in view. Only a new message of their own (or
  // the jump below) starts it: the list scrolls down even when they had scrolled up, and again each
  // time its rows are measured (a send can come before the list has settled, and the first scroll
  // then stops short). The viewer's own scrolling ends it. A send that works or fails, a retry
  // that finishes and a new measurement never move a viewer who is not following (#81 review).
  // One state, kept in a ref for the list's callbacks and in state for the jump button.
  const followingNow = useRef(false);
  const [following, setFollowing] = useState(false);
  const follow = useCallback((on: boolean) => {
    followingNow.current = on;
    setFollowing(on);
  }, []);
  const atBottomNow = useRef(true);
  const toEnd = useCallback(() => {
    list.current?.scrollToIndex({ index: "LAST", align: "end", behavior: "auto" });
  }, []);
  // Each pending message's client ID once seen: a new one is a new message of the viewer's own
  // (send has started following); a retry keeps its ID, and a send that works leaves the list.
  const seen = useRef(new Set<string>());
  useEffect(() => {
    let added = false;
    for (const entry of room.pending) {
      if (seen.current.has(entry.clientId)) continue;
      seen.current.add(entry.clientId);
      added = true;
    }
    if (added && followingNow.current) toEnd();
  }, [room.pending, toEnd]);
  // A failed send adds a "Not sent" line under the message: a viewer at the bottom sees it; a viewer
  // who has scrolled up keeps their place and gets the button below instead.
  const failedCount = room.pending.filter((entry) => entry.status === "failed").length;
  const showNotSent = useCallback(() => {
    if (!followingNow.current && !atBottomNow.current) return;
    follow(true);
    toEnd();
  }, [follow, toEnd]);
  const onBottom = useCallback((bottom: boolean) => {
    atBottomNow.current = bottom;
    setAtBottom(bottom);
  }, []);
  // The jump's wait for its Retry to render, cancelled when the viewer scrolls or leaves.
  const focusTimer = useRef<number | undefined>(undefined);
  const stopFocus = useCallback(() => {
    window.clearTimeout(focusTimer.current);
    focusTimer.current = undefined;
  }, []);
  useEffect(() => stopFocus, [slug, stopFocus]);
  // Only the viewer's own scrolling ends following; scrolls the list makes itself do not.
  const scroller = useRef<HTMLElement | null>(null);
  const unpin = useCallback(() => {
    stopFocus();
    if (followingNow.current) follow(false);
  }, [follow, stopFocus]);
  const setScroller = useCallback(
    (element: HTMLElement | Window | null) => {
      const previous = scroller.current;
      if (previous)
        for (const name of ["wheel", "touchmove", "keydown", "pointerdown"] as const)
          previous.removeEventListener(name, unpin);
      scroller.current = element instanceof HTMLElement ? element : null;
      if (scroller.current)
        for (const name of ["wheel", "touchmove", "keydown", "pointerdown"] as const)
          scroller.current.addEventListener(name, unpin, { passive: true });
    },
    [unpin],
  );
  const jumpToNotSent = useCallback(() => {
    follow(true);
    toEnd();
    // The row renders once it is in view; then the keyboard lands on its Retry.
    stopFocus();
    let tries = 0;
    const focusRetry = () => {
      const button = scroller.current?.querySelector<HTMLElement>("[data-not-sent-retry]");
      if (button) {
        focusTimer.current = undefined;
        button.focus();
      } else if ((tries += 1) < 20) focusTimer.current = window.setTimeout(focusRetry, 50);
      else focusTimer.current = undefined;
    };
    focusTimer.current = window.setTimeout(focusRetry, 50);
  }, [follow, stopFocus, toEnd]);

  const send = useCallback(
    (body: string) => {
      follow(true);
      room.send(body).catch((cause) => {
        showNotSent();
        notify("error", t(errorKey(cause, "errors:chat.sendFailed")));
      });
    },
    [follow, room, showNotSent, t],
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
  // A retry is not a new message: it leaves following as it is.
  const retry = useCallback(
    (clientId: string) => {
      room.retry(clientId).catch((cause) => {
        showNotSent();
        notify("error", t(errorKey(cause, "errors:chat.sendFailed")));
      });
    },
    [room, showNotSent, t],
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
      onLeft={() => void navigate("/chat", { replace: sheet.open })}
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
            <h1 className="truncate text-h3">{title}</h1>
            {data && (
              <p className="truncate text-small text-text-muted">
                {t("chat:room.members", { count: data.confirmed_count })}
                {" · "}
                {data.viewer?.role === "host"
                  ? t("chat:room.youHost")
                  : data.organiser_name
                    ? t("chat:room.hostedBy", {
                        name: person(data.organiser_name, data.organiser_deleted),
                      })
                    : null}
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("chat:room.info")}
            aria-expanded={infoOpen}
            onClick={toggleInfo}
          >
            <Info aria-hidden="true" />
          </Button>
        </header>

        {data && (
          <p className="border-b border-border bg-surface-muted px-4 py-2 text-small text-text-muted">
            <strong className="font-semibold text-text">
              {formatDateTime(data.starts_at, locale)}
            </strong>
            {" · "}
            {data.venue.name}
            {" · "}
            {price ?? t("activity:bar.free")}
          </p>
        )}

        <div className="relative min-h-0 flex-1">
          <div className="h-full" role="log" aria-label={t("chat:room.conversation")}>
            {room.history.isPending && (
              <Waiting className="p-4">
                <div className="flex flex-col gap-3">
                  <Skeleton className="h-10 w-2/3 rounded-xl" />
                  <Skeleton className="ml-auto h-10 w-1/2 rounded-xl" />
                  <Skeleton className="h-10 w-3/5 rounded-xl" />
                </div>
              </Waiting>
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
                scrollerRef={setScroller}
                style={{ height: "100%" }}
                data={rows}
                firstItemIndex={FIRST_INDEX - room.olderCount}
                initialTopMostItemIndex={{ index: "LAST", align: "end" }}
                followOutput={(bottom) => (bottom ? "smooth" : false)}
                atBottomStateChange={onBottom}
                totalListHeightChanged={() => {
                  if (followingNow.current) toEnd();
                }}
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
                        className="flex items-center justify-center gap-2 py-3 text-small text-text-muted"
                      >
                        <PendingStar />
                        {t("chat:room.loadingOlder")}
                      </p>
                    ) : !room.history.hasNextPage ? (
                      <p className="py-6 text-center text-body text-text-muted">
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
          {failedCount > 0 && !atBottom && !following && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="absolute bottom-3 left-1/2 -translate-x-1/2 gap-1.5 bg-surface shadow-sm"
              onClick={jumpToNotSent}
            >
              <ArrowDown aria-hidden="true" className="size-4" />
              {failedCount === 1
                ? t("chat:room.notSentOne")
                : t("chat:room.notSentMany", { count: failedCount })}
            </Button>
          )}
        </div>

        {room.readOnly ? (
          <div className="border-t border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-body text-text-muted">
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
        <Sheet open={sheet.open} onOpenChange={sheet.onOpenChange}>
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
