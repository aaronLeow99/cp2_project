// An activity opened from a card on Home or Explore (ui-spec 7.2 ActivityPanel, D-39), after the web's
// ActivityPanel: what someone needs to decide, one main action, and the way to the full page. The card's
// own data shows at once; the seats and the viewer's place wait for the server. It never shows an
// address, also not to a member (INV-20): that is on the page. The list below stays as it is.
import { formatPrice } from "@gatherx/i18n/format";
import { formatDay } from "@gatherx/i18n/time";
import { usePathname } from "expo-router";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import CircleUserRound from "lucide-react-native/icons/circle-user-round";
import MapPin from "lucide-react-native/icons/map-pin";
import UsersRound from "lucide-react-native/icons/users-round";
import Wallet from "lucide-react-native/icons/wallet";
import { createElement, useEffect, useState, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { LEVELS } from "../../l0-foundations/level-visual";
import { AppText, Button, Row, Skeleton } from "../../l1-controls";
import { ErrorState, Sheet, Toaster } from "../../l2-compositions";
import { useCategoryName, useSeats } from "../../l3-components/ActivityCard";
import { LevelBadge } from "../../l3-components/LevelBadge";
import { timeSpan, type RsvpLevel } from "../../lib/activity-facts";
import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { usePersonName } from "../../lib/person-name";
import { useNow } from "../../lib/use-now";
import { viewerOf } from "../../lib/viewer";
import { apiUrl } from "../auth/session";
import { VerifyEmailBanner } from "../auth/VerifyEmailBanner";
import { ConnectionBanner } from "../connection/ConnectionBanner";
import { useActivitySheet } from "../discovery/activity-sheet";
import { useActivity, useActivityAreaNames } from "../discovery/mobile";
import { openActivity } from "../discovery/open-activity";
import { useCategories } from "../onboarding/mobile";
import { ActivityPicture } from "../photo/ActivityPicture";
import { usePhoto } from "../photo/use-photo";
import { attributionFrom, type OpenedFrom } from "../rsvp/attribution";
import { LevelChoice, levelConfirm, levelTitle } from "../rsvp/LevelSheet";
import { RsvpBar, type LevelQuestion } from "../rsvp/RsvpBar";
import { activityLink, canShare } from "../share/links";
import { useCopyLink } from "../share/use-copy-link";
import { useActivityRealtime } from "./use-activity-realtime";

/** Mounted once, over every page. Going to another page closes it, also when a link or a notification does. */
export function ActivitySheet() {
  const { shown, open, close } = useActivitySheet();
  const pathname = usePathname();
  useEffect(() => close, [close, pathname]);
  return shown && <OpenedActivity key={shown.opened} listed={shown.activity} from={shown.from} open={open} onClose={close} />;
}

type Props = { listed: Activity; from: OpenedFrom; open: boolean; onClose: () => void };

function OpenedActivity({ listed, from, open, onClose }: Props) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const detail = useActivity(listed.id, open);
  const { photo } = usePhoto((detail.data ?? listed).cover_url);
  useActivityRealtime(detail.data ?? listed);
  const now = new Date(useNow());
  /** The level being chosen: it takes the place of the content, and closing goes back to it. */
  const [asked, setAsked] = useState<(LevelQuestion & { level: RsvpLevel | null; tried: boolean }) | null>(null);

  const messages = <Toaster closeLabel={t("common:close")} />;
  if (detail.data === null)
    return (
      <Sheet visible={open} title={t("activity:notFound.title")} onClose={onClose} closeLabel={t("common:close")}>
        <AppText variant="muted">{t("activity:notFound.body")}</AppText>
      </Sheet>
    );

  const activity = detail.data ?? listed;
  let foot: ReactNode;
  if (detail.data)
    foot = (
      // Hidden while the level is chosen, not taken away: it does the joining.
      <View style={{ display: asked ? "none" : "flex" }}>
        <RsvpBar
          activity={detail.data}
          now={now}
          attribution={attributionFrom(from)}
          inSheet={{ onAskLevel: (question) => setAsked({ ...question, level: question.initial, tried: false }), onLeave: onClose }}
        />
      </View>
    );
  else if (detail.isError)
    foot = (
      <View style={{ paddingHorizontal: space.xl, paddingVertical: space.md }}>
        <ErrorState
          message={t(errorKey(detail.error, "errors:activity.loadFailed"))}
          retryLabel={t("common:retry")}
          busy={detail.isFetching}
          onRetry={() => void detail.refetch()}
        />
      </View>
    );
  else
    foot = (
      <View style={{ paddingHorizontal: space.xl, paddingVertical: space.md, gap: space.md }}>
        <Skeleton style={{ height: 44, width: 160 }} />
        <Skeleton style={{ height: 48, width: 144, borderRadius: 24 }} />
      </View>
    );

  return (
    <Sheet
      visible={open}
      title={asked ? t(levelTitle(asked.mode)) : activity.title}
      cover={asked ? undefined : <Cover activity={activity} />}
      coverIsPhoto={Boolean(photo)}
      onClose={asked ? () => setAsked(null) : onClose}
      closeLabel={asked ? t("activity:levelPicker.cancel") : t("common:close")}
      overlay={messages}
      footer={
        <>
          {(detail.data || !detail.isError) && <ConnectionBanner inSheet />}
          {foot}
          {asked && (
            <Button
              variant="primary"
              label={t(levelConfirm(asked.mode))}
              onPress={() => {
                if (asked.level === null) return setAsked({ ...asked, tried: true });
                setAsked(null);
                asked.confirm(asked.level);
              }}
            />
          )}
        </>
      }
    >
      {asked ? (
        <LevelChoice
          activityLevel={activity.level}
          level={asked.level}
          missing={asked.tried && asked.level === null}
          onChange={(level) => setAsked({ ...asked, level })}
        />
      ) : (
        <Summary activity={activity} fresh={detail.data !== undefined} now={now} from={from} onClose={onClose} />
      )}
    </Sheet>
  );
}

function useCategory(activity: Activity) {
  return useCategories().data?.find(({ id }) => id === activity.category_id);
}

/** The card's picture, at most 30% of the screen high. */
function Cover({ activity }: { activity: Activity }) {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  return (
    <View style={{ maxHeight: height * 0.3, justifyContent: "center", overflow: "hidden", borderBottomWidth: 2, borderBottomColor: colors[LEVELS[activity.level].gold] }}>
      <ActivityPicture activity={activity} icon={useCategory(activity)?.icon} />
    </View>
  );
}

type SummaryProps = {
  activity: Activity;
  /** Read from the server for this sheet, not only taken from the list. */
  fresh: boolean;
  now: Date;
  from: OpenedFrom;
  onClose: () => void;
};

function Summary({ activity, fresh, now, from, onClose }: SummaryProps) {
  const { t } = useAppTranslation();
  const person = usePersonName();
  const locale = useLocale();
  const { space } = useTheme();
  const categoryName = useCategoryName()(useCategory(activity));
  const area = useActivityAreaNames().get(activity.venue.area_id);
  const seats = useSeats(activity);
  const price = formatPrice(activity.fee_minor_units, activity.currency);
  const link = useCopyLink();
  return (
    <View style={{ gap: space.lg }}>
      {fresh && viewerOf(activity).joinBlocked === "email_not_verified" && <VerifyEmailBanner />}
      <View style={{ gap: space.sm }}>
        <Row>
          <LevelBadge level={activity.level} />
          <AppText variant="muted">{categoryName}</AppText>
        </Row>
        <AppText variant="heading">{activity.title}</AppText>
      </View>
      <View accessibilityLabel={t("activity:facts.label")} style={{ gap: space.sm }}>
        <Fact icon={CalendarDays}>{`${formatDay(activity.starts_at, locale)} · ${timeSpan(activity.starts_at, activity.ends_at, locale)}`}</Fact>
        {area !== undefined && <Fact icon={MapPin}>{area}</Fact>}
        <Fact icon={Wallet}>{price ? t("activity:bar.perPerson", { price }) : t("activity:bar.free")}</Fact>
        <Fact icon={UsersRound}>{fresh ? seats : null}</Fact>
        <Fact icon={CircleUserRound}>{activity.organiser_hidden ? t("activity:host.hidden") : t("activity:host.by", { name: person(activity.organiser_name, activity.organiser_deleted) })}</Fact>
      </View>
      {activity.description.trim() !== "" && <AppText numberOfLines={4}>{activity.description.trim()}</AppText>}
      <Row>
        {canShare(activity, now) && (
          <Button variant="outline" label={t("activity:share.copy")} onPress={() => void link.copy(activityLink(apiUrl, activity.public_slug))} />
        )}
        <Button
          variant="outline"
          accessibilityRole="link"
          label={t("home:card.details")}
          onPress={() => {
            onClose();
            openActivity(activity.id, from);
          }}
        />
      </Row>
      {link.text}
    </View>
  );
}

/** One line with its icon; a grey bar while the text is not known yet. */
function Fact({ icon, children }: { icon: typeof MapPin; children: string | null }) {
  const { colors, space } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: space.md }}>
      <View style={{ paddingTop: 2 }}>{createElement(icon, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}</View>
      {children === null ? <Skeleton style={{ height: 24, width: 96 }} /> : <AppText style={{ flex: 1 }}>{children}</AppText>}
    </View>
  );
}
