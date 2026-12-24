// A profile (A1.07), after the web's ProfileRoute: the header, the charts, then the owner's next
// activities and the history. A private profile and a missing one say the same.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { formatDate, formatDateTime } from "@gatherx/i18n/time";
import { router } from "expo-router";
import { useState } from "react";
import { Image, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Avatar, Button, PressableScale, Skeleton } from "../../l1-controls";
import { EmptyState, ErrorState, Notice, Screen, Tabs } from "../../l2-compositions";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { openActivity } from "../discovery/open-activity";
import { ListPanel } from "../manage/ListPanel";
import { useCategories } from "../onboarding/mobile";
import { openedFrom } from "../rsvp/attribution";
import type { ProfileView } from "./api";
import { Charts } from "./Charts";
import { useMyGroups, useProfile, useProfileHistory, useProfileImage, useProfileStats } from "./use-profile";

const EDGES = ["left", "right", "bottom"] as const;

export function ProfilePage({ username }: { username: string }) {
  const { t } = useAppTranslation();
  const { radius } = useTheme();
  const [pulled, setPulled] = useState(false);
  const profile = useProfile(username);
  if (pulled && !profile.isRefetching) setPulled(false);
  const view = profile.data;
  const own = view?.relation === "self";
  // Someone else's profile is shown only once the server has said again that this user may see it.
  const allowed = Boolean(view) && !profile.isError && (own || !profile.isFetching);
  const stats = useProfileStats(username, allowed);
  const history = useProfileHistory(username, allowed);
  const denied = view === null || stats.data === null || (history.data?.pages.includes(null) ?? false);
  const failed = (message: string, query: { isFetching: boolean; refetch: () => unknown }) => (
    <ErrorState message={message} retryLabel={t("common:retry")} busy={query.isFetching} onRetry={() => void query.refetch()} />
  );
  return (
    <Screen
      edges={[...EDGES]}
      refreshing={pulled}
      onRefresh={() => {
        setPulled(true);
        void profile.refetch();
        if (allowed) {
          void stats.refetch();
          void history.refetch();
        }
      }}
    >
      {denied ? (
        <>
          <AppText variant="title">{t("profile:notFound")}</AppText>
          <Button variant="outline" accessibilityRole="link" label={t("common:forbidden.home")} onPress={() => router.navigate("/home")} />
        </>
      ) : profile.isError ? (
        failed(t("profile:loadFailed"), profile)
      ) : !view || !allowed ? (
        <Skeleton style={{ height: 280, borderRadius: radius.xl }} />
      ) : (
        <>
          <Header view={view} own={own} />
          {stats.isError ? failed(t("profile:loadFailed"), stats) : stats.data ? <Charts stats={stats.data} own={own} /> : <Skeleton style={{ height: 280, borderRadius: radius.lg }} />}
          <Activities username={username} own={own} history={history} />
        </>
      )}
    </Screen>
  );
}

function Header({ view, own }: { view: ProfileView; own: boolean }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius, space } = useTheme();
  const avatar = useProfileImage(view.avatar_url);
  const banner = useProfileImage(view.banner_url);
  return (
    <View style={{ borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: "hidden" }}>
      <View style={{ aspectRatio: 3, backgroundColor: colors.surfaceMuted }}>
        {banner && <Image accessible={false} source={{ uri: banner }} resizeMode="cover" style={{ width: "100%", height: "100%" }} />}
      </View>
      <View style={{ padding: space.lg, paddingTop: 0, gap: space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: space.md }}>
          <View style={{ marginTop: -36, padding: 4, borderRadius: 44, backgroundColor: colors.surface }}>
            <Avatar name={view.display_name} uri={avatar} size={80} />
          </View>
          {own && <Button variant="outline" label={t("profile:edit.title")} onPress={() => router.push("/profile/edit")} />}
        </View>
        <AppText variant="title">{view.display_name}</AppText>
        <AppText variant="muted">@{view.username}</AppText>
        {view.bio && <AppText style={{ marginTop: space.sm }}>{view.bio}</AppText>}
        <AppText variant="muted" style={{ marginTop: space.sm }}>
          {[view.home_area_name, t("profile:joined", { date: formatDate(view.member_since, locale) })].filter(Boolean).join(" · ")}
        </AppText>
      </View>
    </View>
  );
}

function Activities({ username, own, history }: { username: string; own: boolean; history: ReturnType<typeof useProfileHistory> }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { radius, space } = useTheme();
  const [picked, setPicked] = useState("groups");
  const tab = own ? picked : "history";
  const groups = useMyGroups(username, own && tab === "groups");
  const { data: categories } = useCategories();
  const category = (id: string) => {
    const found = categories?.find((item) => item.id === id);
    return found && (isCategoryCode(found.code) ? t(`categories:${found.code}`) : found.name);
  };
  const query = tab === "groups" ? groups : history;
  const rows =
    tab === "groups"
      ? (groups.data ?? []).map((item) => ({ id: item.id, slug: item.public_slug, title: item.title, facts: formatDateTime(item.starts_at, locale) }))
      : (history.data?.pages.flatMap((page) => page?.items ?? []) ?? []).map((item) => ({
          id: item.activity_id,
          slug: item.public_slug,
          title: item.title,
          facts: [formatDateTime(item.starts_at, locale), category(item.category_id), own && item.outcome ? t(`profile:outcome.${item.outcome}`) : null].filter(Boolean).join(" · "),
        }));
  return (
    <View style={{ gap: space.md }}>
      <View style={{ marginHorizontal: -space.xl }}>
        <Tabs
          inset="xl"
          items={[...(own ? [{ key: "groups", label: t("profile:groups") }] : []), { key: "history", label: t("profile:history") }]}
          value={tab}
          onChange={setPicked}
        />
      </View>
      <AppText variant="heading">{t(tab === "groups" ? "profile:upcoming" : "profile:recent")}</AppText>
      {query.isPending ? (
        <Skeleton style={{ height: 120, borderRadius: radius.lg }} />
      ) : query.isError && !query.data ? (
        <ErrorState message={t("profile:loadFailed")} retryLabel={t("common:retry")} busy={query.isFetching} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState message={t(tab === "groups" ? "profile:noGroups" : "profile:noHistory")} />
      ) : (
        <ListPanel>
          {rows.map((row) => (
            <PressableScale
              key={row.id}
              radius={radius.lg}
              accessibilityRole="link"
              onPress={() => openActivity(row.slug, openedFrom("other"))}
              style={{ minHeight: 64, justifyContent: "center", paddingHorizontal: space.lg, paddingVertical: space.md }}
            >
              <AppText variant="card">{row.title}</AppText>
              <AppText variant="muted">{row.facts}</AppText>
            </PressableScale>
          ))}
        </ListPanel>
      )}
      {tab === "history" && history.hasNextPage && (
        <Button variant="outline" label={t("profile:more")} pending={history.isFetchingNextPage} onPress={() => void history.fetchNextPage()} />
      )}
      <Notice tone="error" message={tab === "history" && history.isFetchNextPageError ? t("profile:loadFailed") : ""} />
    </View>
  );
}
