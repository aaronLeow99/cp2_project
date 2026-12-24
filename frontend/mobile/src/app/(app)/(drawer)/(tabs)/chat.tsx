// Messages (A1.05), after the web's ChatList: one conversation per activity, the latest first, with
// a search over the names already loaded.
import { formatDay, formatTime } from "@gatherx/i18n/time";
import { router } from "expo-router";
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import BellOff from "lucide-react-native/icons/bell-off";
import { createElement, useState } from "react";
import { FlatList, View } from "react-native";

import { useTheme } from "../../../../l0-foundations";
import { AppText, Avatar, Button, PressableScale, Skeleton } from "../../../../l1-controls";
import { EmptyState, ErrorState, Notice, PullToRefresh, SearchField } from "../../../../l2-compositions";
import { useMe } from "../../../../l4-features/auth/use-me";
import { useNoticeLine } from "../../../../l4-features/chat/MessageRow";
import type { ChatSummary } from "../../../../l4-features/chat/models";
import { dayKey, isMuted, previewParts } from "../../../../l4-features/chat/timeline";
import { useChats } from "../../../../l4-features/chat/use-chats";
import { errorKey } from "../../../../lib/errors";
import { useAppTranslation, useLocale } from "../../../../lib/i18n";

function usePreview() {
  const { t } = useAppTranslation();
  const notice = useNoticeLine();
  return (chat: ChatSummary, viewerId: string | undefined): string => {
    const parts = previewParts(chat, viewerId);
    if (!parts) return t("chat:list.ready");
    if (parts.kind === "notice") return notice(parts.notice);
    if (parts.kind === "poll") return t("chat:list.poll", { question: parts.question });
    return `${parts.own ? t("chat:list.you") : (parts.sender ?? t("chat:room.deletedUser"))}: ${parts.text}`;
  };
}

function ChatItem({ chat, viewerId }: { chat: ChatSummary; viewerId: string | undefined }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, fonts, radius, space } = useTheme();
  const preview = usePreview()(chat, viewerId);
  const at = chat.last_message?.created_at ?? chat.joined_at;
  const time = dayKey(at) === dayKey(new Date()) ? formatTime(at, locale) : formatDay(at, locale);
  const muted = isMuted(chat.muted_until, new Date());
  const unread = chat.unread_count;
  const loud = unread > 0 && !muted;
  return (
    <PressableScale
      radius={radius.md}
      accessibilityRole="link"
      accessibilityLabel={[chat.title, unread > 0 ? t("chat:list.unread", { count: unread }) : null, muted ? t("chat:list.muted") : null, preview, time]
        .filter(Boolean)
        .join(", ")}
      onPress={() => router.push({ pathname: "/chat/[id]", params: { id: chat.activity_id } })}
      style={{ minHeight: 72, flexDirection: "row", alignItems: "center", gap: space.md, padding: space.sm }}
    >
      <Avatar name={chat.title} size={48} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <AppText numberOfLines={1} style={{ flex: 1, fontFamily: loud ? fonts.semibold : fonts.medium }}>{chat.title}</AppText>
          <AppText variant="small">{time}</AppText>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <AppText variant="muted" numberOfLines={1} style={{ flex: 1 }}>{preview}</AppText>
          {muted && createElement(BellOff, { size: 16, strokeWidth: 1.75, color: colors.textMuted })}
          {unread > 0 && (
            <AppText
              maxFontSizeMultiplier={1.3}
              style={{
                minWidth: 20,
                paddingHorizontal: 5,
                borderRadius: 10,
                overflow: "hidden",
                textAlign: "center",
                fontFamily: fonts.semibold,
                fontSize: 11,
                lineHeight: 18,
                borderWidth: 1,
                borderColor: muted ? colors.input : colors.primary,
                backgroundColor: muted ? undefined : colors.primary,
                color: muted ? colors.textMuted : colors.primaryFg,
              }}
            >
              {unread > 99 ? "99+" : unread}
            </AppText>
          )}
        </View>
      </View>
    </PressableScale>
  );
}

export default function ChatScreen() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const barHeight = useBottomTabBarHeight();
  const viewerId = useMe().data?.id;
  const chats = useChats();
  const [query, setQuery] = useState("");
  const [pulled, setPulled] = useState(false);
  if (pulled && !chats.isRefetching) setPulled(false);
  const all = chats.data?.pages.flatMap((page) => page.items) ?? [];
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? all.filter((chat) => chat.title.toLocaleLowerCase().includes(needle)) : all;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: barHeight + space.xl, gap: space.xs }}
      keyboardShouldPersistTaps="handled"
      data={shown}
      keyExtractor={(chat) => chat.activity_id}
      refreshControl={
        <PullToRefresh
          refreshing={pulled}
          onRefresh={() => {
            setPulled(true);
            void chats.refetch();
          }}
        />
      }
      renderItem={({ item }) => <ChatItem chat={item} viewerId={viewerId} />}
      ListHeaderComponent={
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <AppText variant="title">{t("chat:list.title")}</AppText>
          {all.length > 0 && (
            <View style={{ flexDirection: "row" }}>
              <SearchField
                label={t("chat:list.search")}
                placeholder={t("chat:list.search")}
                clearLabel={t("app:search.clear")}
                value={query}
                onChange={setQuery}
                onSubmit={() => undefined}
                onClear={() => setQuery("")}
              />
            </View>
          )}
          {chats.isPending && [0, 1, 2].map((key) => <Skeleton key={key} style={{ height: 72 }} />)}
          {chats.isError && !chats.data && (
            <ErrorState message={t(errorKey(chats.error, "chat:list.failed"))} retryLabel={t("common:retry")} busy={chats.isFetching} onRetry={() => void chats.refetch()} />
          )}
          {chats.isSuccess && all.length === 0 && (
            <>
              <AppText variant="heading">{t("chat:list.empty.title")}</AppText>
              <EmptyState message={t("chat:list.empty.body")}>
                <Button variant="outline" accessibilityRole="link" label={t("chat:list.empty.cta")} onPress={() => router.navigate("/explore")} />
              </EmptyState>
            </>
          )}
          {all.length > 0 && shown.length === 0 && <AppText variant="muted">{t("chat:list.noMatch")}</AppText>}
        </View>
      }
      ListFooterComponent={
        chats.hasNextPage ? (
          <View style={{ gap: space.sm, paddingTop: space.md }}>
            <Button variant="outline" label={t("chat:list.more")} pending={chats.isFetchingNextPage} onPress={() => void chats.fetchNextPage()} />
            {chats.isFetchNextPageError && <Notice tone="error" message={t("chat:list.failed")} />}
          </View>
        ) : null
      }
    />
  );
}
