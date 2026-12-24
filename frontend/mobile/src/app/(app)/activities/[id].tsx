// The activity screen (A1.03), after the web's /a/:slug and ui-spec 11: the cover, the details, the
// viewer's reminders and gear, and the action bar fixed at the bottom with one state at a time. The route
// parameters say where the screen was opened from, for join attribution (ADR 0014).
import { BlurTargetView } from "expo-blur";
import { router, useLocalSearchParams } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import { createElement, useRef, useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, StatusBar, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { onPhoto, useTheme } from "../../../l0-foundations";
import { AppText, Button, IconButton, Skeleton } from "../../../l1-controls";
import { ErrorState, GlassBar } from "../../../l2-compositions";
import { ActivityCover } from "../../../l3-components/ActivityCover";
import { ActivityDetails } from "../../../l4-features/activity/ActivityDetails";
import { useActivityRealtime } from "../../../l4-features/activity/use-activity-realtime";
import { VerifyEmailBanner } from "../../../l4-features/auth/VerifyEmailBanner";
import { useActivity } from "../../../l4-features/discovery/mobile";
import { GearList } from "../../../l4-features/gear/GearList";
import { useCategories, useRegions } from "../../../l4-features/onboarding/mobile";
import { attributionFrom } from "../../../l4-features/rsvp/attribution";
import { Reminders } from "../../../l4-features/rsvp/Reminders";
import { RsvpBar } from "../../../l4-features/rsvp/RsvpBar";
import { phase } from "../../../lib/activity-facts";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import type { Activity } from "../../../lib/models";
import { useNow } from "../../../lib/use-now";
import { viewerOf } from "../../../lib/viewer";

const HEADER = 56;

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/home");
}

/** The bar over the cover; it turns solid, with the title, once the cover has scrolled away. */
function TopBar({ solid, title }: { solid: boolean; title: string }) {
  const { t } = useAppTranslation();
  const { colors, scheme, space } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <>
      <StatusBar barStyle={!solid || scheme === "dark" ? "light-content" : "dark-content"} />
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          paddingTop: insets.top,
          minHeight: insets.top + HEADER,
          flexDirection: "row",
          alignItems: "center",
          gap: space.sm,
          paddingHorizontal: space.xs,
          backgroundColor: solid ? colors.surface : "transparent",
          borderBottomWidth: solid ? 1 : 0,
          borderBottomColor: colors.border,
        }}
      >
        <IconButton accessibilityLabel={t("app:activity.back")} onPress={goBack}>
          {createElement(ArrowLeft, { size: 24, strokeWidth: 1.75, color: solid ? colors.text : onPhoto.text })}
        </IconButton>
        {solid && <AppText variant="card" numberOfLines={1} style={{ flex: 1 }}>{title}</AppText>}
      </View>
    </>
  );
}

/** A screen without an activity: loading, failed or not available. */
function Plain({ children }: { children: ReactNode }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, paddingTop: insets.top + HEADER + space.lg, paddingHorizontal: space.lg, gap: space.lg }}>{children}</View>
      <TopBar solid title={t("nav:activity")} />
    </View>
  );
}

export default function ActivityScreen() {
  const params = useLocalSearchParams<{ id: string; source?: string; impressionId?: string }>();
  const { t } = useAppTranslation();
  const { radius, space } = useTheme();
  const result = useActivity(params.id);

  if (result.isPending)
    return (
      <Plain>
        <Skeleton style={{ height: 220, borderRadius: radius.lg }} />
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} style={{ flex: 1, height: 80, borderRadius: radius.lg }} />
          ))}
        </View>
        <Skeleton style={{ height: 200, borderRadius: radius.lg }} />
      </Plain>
    );
  if (result.isError && !result.data)
    return (
      <Plain>
        <ErrorState
          message={t(errorKey(result.error, "errors:activity.loadFailed"))}
          retryLabel={t("common:retry")}
          busy={result.isFetching}
          onRetry={() => void result.refetch()}
        />
      </Plain>
    );
  if (!result.data)
    return (
      <Plain>
        <AppText variant="title">{t("activity:notFound.title")}</AppText>
        <AppText variant="muted">{t("activity:notFound.body")}</AppText>
        <Button variant="outline" accessibilityRole="link" label={t("activity:bar.explore")} onPress={() => router.dismissTo("/explore")} />
      </Plain>
    );
  return (
    <Loaded
      key={result.data.id}
      activity={result.data}
      from={params}
      refreshing={result.isRefetching}
      onRefresh={() => void result.refetch()}
    />
  );
}

function Loaded({ activity, from, refreshing, onRefresh }: { activity: Activity; from: unknown; refreshing: boolean; onRefresh: () => void }) {
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const now = new Date(useNow());
  useActivityRealtime(activity.id);
  const categories = useCategories();
  const regions = useRegions();
  const blurTarget = useRef<View>(null);
  const [coverHeight, setCoverHeight] = useState(320);
  const [solid, setSolid] = useState(false);
  const [barHeight, setBarHeight] = useState(120);
  // A pull shows the spinner; a refetch by itself does not.
  const [pulled, setPulled] = useState(false);
  if (pulled && !refreshing) setPulled(false);

  const category = categories.data?.find((item) => item.id === activity.category_id);
  const area = regions.data?.find((region) => region.id === activity.venue.area_id);
  const state = regions.data?.find((region) => region.id === area?.parent_id);
  const viewer = viewerOf(activity);
  const confirmed = viewer.rsvp?.status === "confirmed" && activity.status === "published" && phase(activity, now) === "upcoming";

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ paddingBottom: barHeight + space.xl }}
          scrollEventThrottle={32}
          onScroll={({ nativeEvent }) => setSolid(nativeEvent.contentOffset.y > coverHeight - insets.top - HEADER)}
          refreshControl={
            <RefreshControl
              refreshing={pulled}
              progressViewOffset={insets.top + HEADER}
              onRefresh={() => {
                setPulled(true);
                onRefresh();
              }}
            />
          }
        >
          <View onLayout={({ nativeEvent }) => setCoverHeight(nativeEvent.layout.height)}>
            <ActivityCover activity={activity} icon={category?.icon} topInset={insets.top} />
          </View>
          <View style={{ padding: space.lg, gap: space.xl }}>
            {viewer.joinBlocked === "email_not_verified" && <VerifyEmailBanner />}
            <ActivityDetails
              activity={activity}
              category={category}
              area={area ? (state ? `${state.name} · ${area.name}` : area.name) : null}
              now={now}
            />
            {confirmed && viewer.rsvp && <Reminders activityId={activity.id} rsvpId={viewer.rsvp.id} />}
            {(viewer.role.kind === "host" || viewer.role.kind === "member" || viewer.role.kind === "offered") && (
              <GearList activity={activity} offerUntil={viewer.role.kind === "offered" ? viewer.role.until : null} />
            )}
          </View>
        </ScrollView>
      </BlurTargetView>
      <TopBar solid={solid} title={activity.title} />
      <View
        onLayout={({ nativeEvent }) => setBarHeight(nativeEvent.layout.height)}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        <GlassBar target={blurTarget}>
          <View style={{ paddingBottom: insets.bottom }}>
            <RsvpBar activity={activity} now={now} attribution={attributionFrom(from)} />
          </View>
        </GlassBar>
      </View>
    </View>
  );
}
