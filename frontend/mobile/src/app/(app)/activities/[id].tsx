// The activity screen (A1.03), after the web's /a/:slug and ui-spec 11: the cover, the details, the
// viewer's reminders and gear, and the action bar fixed at the bottom with one state at a time. The route
// parameters say where the screen was opened from, for join attribution (ADR 0014).
import { useQueryClient } from "@tanstack/react-query";
import { BlurTargetView } from "expo-blur";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import Link2 from "lucide-react-native/icons/link-2";
import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, StatusBar, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../../../l0-foundations";
import { AppText, Button, IconButton, Skeleton } from "../../../l1-controls";
import { ErrorState, GlassBar, Notice, PictureGlass, PullToRefresh, type PictureBelow } from "../../../l2-compositions";
import { ActivityCover, TopShade } from "../../../l3-components/ActivityCover";
import { ActivityDetails } from "../../../l4-features/activity/ActivityDetails";
import { useActivityRealtime } from "../../../l4-features/activity/use-activity-realtime";
import { VerifyEmailBanner } from "../../../l4-features/auth/VerifyEmailBanner";
import { apiUrl } from "../../../l4-features/auth/session";
import { useMe } from "../../../l4-features/auth/use-me";
import { useActivity } from "../../../l4-features/discovery/mobile";
import { GearList } from "../../../l4-features/gear/GearList";
import { useInvitePreview } from "../../../l4-features/invites/api";
import { clearInvite, currentInvite, rememberRedeemed, screenKey, type PendingInvite } from "../../../l4-features/invites/pending";
import { ShortfallNotice } from "../../../l4-features/manage/ShortfallNotice";
import { useCategories, useRegions } from "../../../l4-features/onboarding/mobile";
import { ActivityPicture } from "../../../l4-features/photo/ActivityPicture";
import { usePhoto } from "../../../l4-features/photo/use-photo";
import { attributionFrom } from "../../../l4-features/rsvp/attribution";
import { Reminders } from "../../../l4-features/rsvp/Reminders";
import { RsvpBar } from "../../../l4-features/rsvp/RsvpBar";
import { activityLink, canShare } from "../../../l4-features/share/links";
import { useCopyLink } from "../../../l4-features/share/use-copy-link";
import { ActivityTeams } from "../../../l4-features/teams/ActivityTeams";
import { teamsKey } from "../../../l4-features/teams/teams-requests";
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
function TopBar({ title, cover, onCopyLink }: { title: string; cover?: PictureBelow; onCopyLink?: () => void }) {
  const { t } = useAppTranslation();
  const { colors, scheme, space } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const solid = !cover;
  return (
    <>
      {/* Only while this screen is in front: it stays mounted under the pages it opens. */}
      {focused ? <StatusBar barStyle={!solid || scheme === "dark" ? "light-content" : "dark-content"} /> : null}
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
        <PictureGlass below={cover}>
          <IconButton accessibilityLabel={t("app:activity.back")} onPress={goBack}>
            {createElement(ArrowLeft, { size: 24, strokeWidth: 1.75, color: colors.text })}
          </IconButton>
        </PictureGlass>
        <View pointerEvents="none" style={{ flex: 1 }}>{solid && <AppText variant="card" numberOfLines={1}>{title}</AppText>}</View>
        {onCopyLink && (
          <PictureGlass below={cover}>
            <IconButton accessibilityLabel={t("activity:share.copy")} onPress={onCopyLink}>
              {createElement(Link2, { size: 24, strokeWidth: 1.75, color: colors.text })}
            </IconButton>
          </PictureGlass>
        )}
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
      <TopBar title={t("nav:activity")} />
    </View>
  );
}

type Params = { id: string; source?: string; impressionId?: string };

export default function ActivityScreen() {
  const params = useLocalSearchParams<Params>();
  const account = useMe().data?.id;
  return <ActivityPage key={screenKey(params.id, account)} params={params} account={account} />;
}

function ActivityPage({ params, account }: { params: Params; account: string | undefined }) {
  const { t } = useAppTranslation();
  const { radius, space } = useTheme();
  const client = useQueryClient();
  // An invitation opened for this activity: its preview shows until the viewer joins or it runs out.
  const [entry, setEntry] = useState(() => currentInvite(params.id, account));
  const preview = useInvitePreview(entry);
  const detail = useActivity(params.id, !entry);
  const result = entry ? preview : detail;
  const redeemed = preview.isSuccess;
  useEffect(() => {
    if (!entry) return;
    if (redeemed && account) rememberRedeemed(entry, account);
    const timer = setTimeout(() => setEntry(undefined), Math.max(0, entry.deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [account, entry, redeemed]);
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  /** Ends this screen's invitation; false when the screen is no longer open. */
  const finishInvite = () => {
    if (entry) clearInvite(entry);
    setEntry(undefined);
    return shown.current;
  };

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
  const { data: activity } = result;
  return (
    <Loaded
      key={activity.id}
      activity={activity}
      routeId={params.id}
      from={entry ? { source: "share_link" } : params}
      invite={entry}
      onInviteJoined={finishInvite}
      refreshing={result.isRefetching}
      onRefresh={() => {
        void result.refetch();
        // A result comes without an event, so a pull is how a member who has the page open sees it.
        void client.invalidateQueries({ queryKey: teamsKey(activity.id) });
      }}
    />
  );
}

type LoadedProps = {
  activity: Activity;
  /** What the route holds: the activity's id, or its slug when a link opened it. */
  routeId: string;
  from: unknown;
  invite: PendingInvite | undefined;
  onInviteJoined: () => boolean;
  refreshing: boolean;
  onRefresh: () => void;
};

function Loaded({ activity, routeId, from, invite, onInviteJoined, refreshing, onRefresh }: LoadedProps) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const now = new Date(useNow());
  useActivityRealtime(activity, routeId);
  const link = useCopyLink();
  const { photo } = usePhoto(activity.cover_url);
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
          style={{ backgroundColor: colors.bg }}
          contentContainerStyle={{ paddingBottom: barHeight + space.xl }}
          scrollEventThrottle={32}
          onScroll={({ nativeEvent }) => setSolid(nativeEvent.contentOffset.y > coverHeight - insets.top - HEADER)}
          refreshControl={
            <PullToRefresh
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
            {/* No category icon in the star pattern: a long title would cover it, and it is right below. */}
            <ActivityCover activity={activity} picture={<ActivityPicture activity={activity} icon={null} />} topInset={insets.top} />
          </View>
          <View style={{ padding: space.lg, gap: space.xl }}>
            {invite && <Notice message={t("activity:invites.preview")} />}
            {viewer.joinBlocked === "email_not_verified" && <VerifyEmailBanner />}
            <ActivityDetails
              activity={activity}
              category={category}
              area={area ? (state ? `${state.name} · ${area.name}` : area.name) : null}
              now={now}
              notice={viewer.actions.includes("manage") && <ShortfallNotice activity={activity} now={now.getTime()} />}
            />
            {confirmed && viewer.rsvp && <Reminders activityId={activity.id} rsvpId={viewer.rsvp.id} />}
            {(viewer.role.kind === "host" || viewer.role.kind === "member" || viewer.role.kind === "offered") && (
              <>
                <ActivityTeams activity={activity} now={now} />
                <GearList activity={activity} offerUntil={viewer.role.kind === "offered" ? viewer.role.until : null} />
              </>
            )}
          </View>
        </ScrollView>
        {!solid && <TopShade topInset={insets.top} />}
      </BlurTargetView>
      <TopBar
        title={activity.title}
        cover={solid ? undefined : { target: blurTarget, isPhoto: Boolean(photo) }}
        onCopyLink={canShare(activity, now) ? () => void link.copy(activityLink(apiUrl, activity.public_slug)) : undefined}
      />
      {link.sheet}
      <View
        onLayout={({ nativeEvent }) => setBarHeight(nativeEvent.layout.height)}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        <GlassBar target={blurTarget}>
          <View style={{ paddingBottom: insets.bottom }}>
            <RsvpBar activity={activity} now={now} attribution={attributionFrom(from)} invite={invite && { token: invite.token, onJoined: onInviteJoined }} />
          </View>
        </GlassBar>
      </View>
    </View>
  );
}
