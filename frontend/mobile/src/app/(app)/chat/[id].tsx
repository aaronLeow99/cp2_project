// One conversation (A1.05), after the web's ChatRoom: header, the plan in one line, the messages
// with the newest at the bottom, and the composer above the keyboard. The route holds the activity's
// id. The list is inverted, so the phone keeps the reader's place when older pages are added.
import { formatPrice } from "@gatherx/i18n/format";
import { formatDateTime } from "@gatherx/i18n/time";
import { BlurTargetView } from "expo-blur";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import Info from "lucide-react-native/icons/info";
import { createElement, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { FlatList, KeyboardAvoidingView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../../../l0-foundations";
import { AppText, Avatar, Button, IconButton, PressableScale, Skeleton } from "../../../l1-controls";
import { ConfirmSheet, ErrorState, GlassBar } from "../../../l2-compositions";
import { Composer } from "../../../l4-features/chat/Composer";
import { InfoSheet } from "../../../l4-features/chat/InfoSheet";
import { MessageRow, type RoomActions } from "../../../l4-features/chat/MessageRow";
import { PollSheet } from "../../../l4-features/chat/PollSheet";
import { buildRows, type TimelineRow } from "../../../l4-features/chat/timeline";
import { useChatRoom } from "../../../l4-features/chat/use-chat-room";
import { useChats } from "../../../l4-features/chat/use-chats";
import { useMe } from "../../../l4-features/auth/use-me";
import { useActivity } from "../../../l4-features/discovery/mobile";
import { openActivity } from "../../../l4-features/discovery/open-activity";
import { activityLink, canShare } from "../../../l4-features/share/links";
import { useCopyLink } from "../../../l4-features/share/use-copy-link";
import { apiUrl } from "../../../l4-features/auth/session";
import { attributionFrom, openedFrom } from "../../../l4-features/rsvp/attribution";
import { useRsvpAction } from "../../../l4-features/rsvp/use-rsvp-action";
import { AppError, errorKey, type TranslationKey } from "../../../lib/errors";
import { useAppTranslation, useLocale } from "../../../lib/i18n";
import type { Activity } from "../../../lib/models";
import { usePersonName } from "../../../lib/person-name";
import { notify } from "../../../lib/toast-store";
import { useAppActive } from "../../../lib/use-app-active";
import { useNow } from "../../../lib/use-now";
import { viewerOf } from "../../../lib/viewer";

/** Nearer to the newest message than this (dp), the reader counts as at the bottom. */
const NEAR_END = 96;

function backToList() {
  if (router.canGoBack()) router.back();
  else router.replace("/chat");
}

export default function ChatRoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Room key={id} id={id} />;
}

function Header({ title, line, onInfo }: { title: string; line: string | null; onInfo: (() => void) | undefined }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: insets.top,
        flexDirection: "row",
        alignItems: "center",
        gap: space.sm,
        paddingHorizontal: space.xs,
        minHeight: insets.top + 56,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface,
      }}
    >
      <IconButton accessibilityLabel={t("chat:room.back")} onPress={backToList}>
        {createElement(ArrowLeft, { size: 24, strokeWidth: 1.75, color: colors.text })}
      </IconButton>
      <Avatar name={title} />
      <View style={{ flex: 1 }}>
        <AppText variant="card" accessibilityRole="header" numberOfLines={1}>{title}</AppText>
        {line !== null && <AppText variant="small" numberOfLines={1}>{line}</AppText>}
      </View>
      {onInfo && (
        <IconButton accessibilityLabel={t("chat:room.info")} onPress={onInfo}>
          {createElement(Info, { size: 24, strokeWidth: 1.75, color: colors.text })}
        </IconButton>
      )}
    </View>
  );
}

/** The date, place and price, always in view (ui-spec 11). */
function PlanLine({ activity }: { activity: Activity }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, space } = useTheme();
  const price = formatPrice(activity.fee_minor_units, activity.currency) ?? t("activity:bar.free");
  return (
    <View style={{ paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surfaceMuted }}>
      <AppText variant="small" style={{ color: colors.text }}>{`${formatDateTime(activity.starts_at, locale)} · ${activity.venue.name} · ${price}`}</AppText>
    </View>
  );
}

function Room({ id }: { id: string }) {
  const { t } = useAppTranslation();
  const person = usePersonName();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const now = new Date(useNow(60_000));
  const me = useMe().data?.id;
  const activity = useActivity(id);
  const chats = useChats();
  const summary = chats.data?.pages.flatMap((page) => page.items).find((chat) => chat.activity_id === id);
  const active = useAppActive();
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const [atEnd, setAtEnd] = useState(true);
  const room = useChatRoom(id, active && focused && atEnd);
  const rows = useMemo(() => buildRows(room.messages, room.pending, me).reverse(), [me, room.messages, room.pending]);
  const list = useRef<FlatList<TimelineRow>>(null);
  const blurTarget = useRef<View>(null);
  const [barHeight, setBarHeight] = useState(64);
  const [info, setInfo] = useState(false);
  const link = useCopyLink();
  const [leaving, setLeaving] = useState(false);
  const [poll, setPoll] = useState({ open: false, opened: 0 });

  const data = activity.data;
  const title = data?.title ?? summary?.title ?? "";
  const gone = data === null || (room.history.error instanceof AppError && room.history.error.key === "chat:room.gone");
  const toEnd = () => list.current?.scrollToOffset({ offset: 0, animated: false });
  const report = (fallback: TranslationKey) => (cause: unknown) => notify("error", t(errorKey(cause, fallback)));

  if (gone)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Header title={title} line={null} onInfo={undefined} />
        <View style={{ flex: 1, justifyContent: "center", alignItems: "flex-start", gap: space.md, padding: space.xl }}>
          <AppText accessibilityLiveRegion="polite">{t("chat:room.gone")}</AppText>
          <Button variant="outline" label={t("chat:room.goBack")} onPress={() => router.dismissTo("/chat")} />
        </View>
      </View>
    );

  const actions: RoomActions = {
    readOnly: room.readOnly,
    onRetry: (clientId) => void room.retry(clientId).catch(report("errors:chat.sendFailed")),
    onVote: (messageId, optionId) => room.vote(messageId, optionId).catch(report("errors:chat.voteFailed")),
    onExpire: () => void room.refresh(),
  };
  const failed = room.pending.filter(({ status }) => status === "failed").length;
  const members = data
    ? [
        t("chat:room.members", { count: data.confirmed_count }),
        viewerOf(data).role.kind === "host" ? t("chat:room.youHost") : data.organiser_name ? t("chat:room.hostedBy", { name: person(data.organiser_name, data.organiser_deleted) }) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  let body: ReactNode;
  if (room.history.isPending)
    body = (
      <View style={{ gap: space.md, padding: space.lg }}>
        <Skeleton style={{ height: 44, width: "66%" }} />
        <Skeleton style={{ height: 44, width: "50%", alignSelf: "flex-end" }} />
        <Skeleton style={{ height: 44, width: "60%" }} />
      </View>
    );
  else if (!room.history.data)
    body = (
      <View style={{ padding: space.lg }}>
        <ErrorState
          message={t(errorKey(room.history.error, "chat:room.failed"))}
          retryLabel={t("common:retry")}
          busy={room.history.isFetching}
          onRetry={() => void room.history.refetch()}
        />
      </View>
    );
  else
    body = (
      <FlatList
        ref={list}
        inverted
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => <MessageRow row={item} now={now} actions={actions} />}
        accessibilityLabel={t("chat:room.conversation")}
        keyboardShouldPersistTaps="handled"
        // Inverted: the top padding is at the newest message, above the composer.
        contentContainerStyle={{ paddingTop: barHeight + space.sm, paddingBottom: space.lg }}
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: NEAR_END }}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent }) => setAtEnd(nativeEvent.contentOffset.y < NEAR_END)}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (room.history.hasNextPage && !room.history.isFetchingNextPage) void room.history.fetchNextPage();
        }}
        ListFooterComponent={
          <View style={{ alignItems: "center", padding: space.lg }}>
            {room.history.isFetchNextPageError ? (
              <Button variant="outline" label={t("chat:room.loadOlder")} pending={room.history.isFetchingNextPage} onPress={() => void room.history.fetchNextPage()} />
            ) : (
              <AppText variant="muted">{t(room.history.hasNextPage ? "chat:room.loadingOlder" : "chat:room.start")}</AppText>
            )}
          </View>
        }
      />
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={title} line={members} onInfo={data ? () => setInfo(true) : undefined} />
      {data && <PlanLine activity={data} />}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        {/* The composer is placed against this box, which the keyboard's padding makes shorter. */}
        <View style={{ flex: 1 }}>
          <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
            <View style={{ flex: 1, backgroundColor: colors.bg }}>{body}</View>
          </BlurTargetView>
          <View onLayout={({ nativeEvent }) => setBarHeight(nativeEvent.layout.height)} style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
            {failed > 0 && !atEnd && (
              <PressableScale
                radius={24}
                accessibilityRole="button"
                onPress={toEnd}
                containerStyle={{ alignSelf: "center", marginBottom: space.sm }}
                style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, borderWidth: 1, borderColor: colors.input, backgroundColor: colors.surface }}
              >
                {createElement(ArrowDown, { size: 16, strokeWidth: 1.75, color: colors.text })}
                <AppText variant="label">{failed === 1 ? t("chat:room.notSentOne") : t("chat:room.notSentMany", { count: failed })}</AppText>
              </PressableScale>
            )}
            <GlassBar target={blurTarget}>
              <View style={{ paddingBottom: insets.bottom }}>
                {room.readOnly ? (
                  <View style={{ padding: space.lg, gap: space.xs }}>
                    <AppText variant="muted">{t("chat:room.readOnly")}</AppText>
                    {data?.status === "cancelled" && data.cancellation_reason && (
                      <AppText variant="muted" style={{ color: colors.text }}>{t("chat:room.reason", { reason: data.cancellation_reason })}</AppText>
                    )}
                  </View>
                ) : (
                  room.history.data && (
                    <Composer
                      activityId={id}
                      onSend={(text) => {
                        room.send(text).catch(report("errors:chat.sendFailed"));
                        toEnd();
                      }}
                      onPoll={data ? () => setPoll(({ opened }) => ({ open: true, opened: opened + 1 })) : undefined}
                    />
                  )
                )}
              </View>
            </GlassBar>
          </View>
        </View>
      </KeyboardAvoidingView>
      {data && (
        <>
          <PollSheet key={poll.opened} visible={poll.open} startsAt={data.starts_at} onClose={() => setPoll((state) => ({ ...state, open: false }))} onCreate={room.createPoll} />
          <InfoSheet
            visible={info}
            activity={data}
            mutedUntil={summary?.muted_until ?? null}
            onClose={() => setInfo(false)}
            onDetails={() => {
              setInfo(false);
              openActivity(id, openedFrom("other"));
            }}
            onCopyLink={
              canShare(data, now)
                ? () => {
                    // The message shows over the page, so the sheet closes first.
                    setInfo(false);
                    void link.copy(activityLink(apiUrl, data.public_slug));
                  }
                : undefined
            }
            onLeave={() => {
              setInfo(false);
              setLeaving(true);
            }}
          />
          {link.sheet}
          <LeaveSheet visible={leaving} activity={data} onClose={() => setLeaving(false)} />
        </>
      )}
    </View>
  );
}

/** The activity page's own question and request, from the group's details. */
function LeaveSheet({ visible, activity, onClose }: { visible: boolean; activity: Activity; onClose: () => void }) {
  const { t } = useAppTranslation();
  const { mutation } = useRsvpAction(activity, viewerOf(activity).rsvp, attributionFrom(undefined));
  return (
    <ConfirmSheet
      visible={visible}
      title={t("activity:bar.confirm.leave.title")}
      body={t("activity:bar.confirm.leave.body")}
      action={t("activity:bar.confirm.leave.action")}
      stay={t("activity:bar.confirm.leave.stay")}
      onStay={onClose}
      onConfirm={() => {
        onClose();
        if (mutation.isPending) return;
        mutation.mutate(
          { action: "leave" },
          {
            onSuccess: () => {
              notify("success", t("activity:bar.done.left"));
              router.dismissTo("/chat");
            },
            onError: (cause) => notify("error", t(errorKey(cause, "errors:rsvp.failed"))),
          },
        );
      }}
    />
  );
}
