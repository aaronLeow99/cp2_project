// What the activity screen says below the cover, after the web's ActivityDetails: category and level,
// time, seats and price, the facts, the description, the host, and the seats with the payment note.
// It reads the server's view of the activity: a non-member's view has no address (INV-20).
import { formatPrice } from "@gatherx/i18n/format";
import { formatDay, formatTime } from "@gatherx/i18n/time";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import ExternalLink from "lucide-react-native/icons/external-link";
import Flag from "lucide-react-native/icons/flag";
import Lock from "lucide-react-native/icons/lock";
import MapPin from "lucide-react-native/icons/map-pin";
import Navigation from "lucide-react-native/icons/navigation";
import UsersRound from "lucide-react-native/icons/users-round";
import { createElement, type ReactNode } from "react";
import { Linking, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { categoryIcon } from "../../l0-foundations/category-visual";
import { AppText, Avatar, PressableScale } from "../../l1-controls";
import { useCategoryName, type CardCategory } from "../../l3-components/ActivityCard";
import { LevelBadge } from "../../l3-components/LevelBadge";
import { isFull, moreNeeded, phase, seatShare, seatsLeft, timeSpan } from "../../lib/activity-facts";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { usePersonName } from "../../lib/person-name";
import { notify } from "../../lib/toast-store";
import { viewerOf } from "../../lib/viewer";

type Icon = typeof MapPin;

/** The least room for a tile, for the Malay "Percuma" in one piece. Three fit side by side from 348 dp; on a narrower phone, or with larger text, the tiles take two lines. */
const TILE = 100;

type Props = {
  activity: Activity;
  category: CardCategory | undefined;
  /** The area as "State · Area", or null until the regions load. */
  area: string | null;
  now: Date;
  /** A line under the summary, where a missing minimum is said too. */
  notice?: ReactNode;
};

export function ActivityDetails({ activity, category, area, now, notice }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, fonts, radius, space } = useTheme();
  const categoryName = useCategoryName()(category);
  const when = phase(activity, now);
  const badge = when === "cancelled" || when === "ended" ? when : isFull(activity) ? "full" : null;
  const needed = moreNeeded(activity);
  const price = formatPrice(activity.fee_minor_units, activity.currency);
  const venue = activity.venue;
  const panel = { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface } as const;
  const host = usePersonName()(activity.organiser_name, activity.organiser_deleted);
  const hostName = activity.organiser_hidden ? t("activity:host.hidden") : host;

  const openMaps = (url: string) => {
    Linking.openURL(url).catch(() => notify("error", t("activity:facts.mapsFailed")));
  };

  return (
    <View style={{ gap: space.xl }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          {createElement(categoryIcon(category?.icon), { size: 20, color: colors.text })}
          <AppText variant="label">{categoryName}</AppText>
        </View>
        <LevelBadge level={activity.level} />
        {badge && (
          <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12, borderWidth: 1, borderColor: badge === "full" ? colors.border : colors.danger }}>
            <AppText variant="small" style={{ fontFamily: fonts.semibold, color: badge === "full" ? colors.text : colors.danger }}>
              {t(`activity:status.${badge}`)}
            </AppText>
          </View>
        )}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Summary label={t("activity:summary.time")} value={formatTime(activity.starts_at, locale)} />
        <Summary label={t("activity:summary.spots")} value={`${activity.confirmed_count}/${activity.max_players}`} />
        <Summary label={t("activity:summary.price")} value={price ?? t("activity:side.free")} note={price ? t("activity:side.perPerson") : undefined} />
      </View>

      {activity.status === "published" && when === "upcoming" && needed > 0 && (
        <View style={[panel, { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, backgroundColor: colors.surfaceMuted }]}>
          {createElement(UsersRound, { size: 20, strokeWidth: 1.75, color: colors.text })}
          <AppText variant="label" style={{ flex: 1 }}>{t("activity:side.moreNeeded", { count: needed })}</AppText>
        </View>
      )}

      {notice}

      <View accessibilityLabel={t("activity:facts.label")} style={panel}>
        <Fact icon={CalendarDays} title={formatDay(activity.starts_at, locale)}>
          <AppText variant="muted">{`${timeSpan(activity.starts_at, activity.ends_at, locale)} · ${t("activity:facts.timeZone")}`}</AppText>
        </Fact>
        <Fact icon={MapPin} title={venue.name} divider>
          <AppText variant="muted">
            {[area, venue.location_precision === "area" ? t("activity:facts.approximate") : null].filter(Boolean).join(" · ")}
          </AppText>
        </Fact>
        {venue.address ? (
          <Fact icon={Navigation} title={venue.address} divider>
            {venue.maps_url && (
              <PressableScale
                radius={radius.xs}
                accessibilityRole="link"
                onPress={() => openMaps(venue.maps_url as string)}
                containerStyle={{ alignSelf: "flex-start" }}
                style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.sm }}
              >
                <AppText variant="label" style={{ color: colors.teal, textDecorationLine: "underline" }}>{t("activity:facts.openMaps")}</AppText>
                {createElement(ExternalLink, { size: 16, strokeWidth: 1.75, color: colors.teal })}
              </PressableScale>
            )}
          </Fact>
        ) : (
          <Fact icon={Lock} title={t("activity:facts.addressHidden")} muted divider />
        )}
        {/* The API leaves it out for everyone who may not see the address (INV-20). */}
        {activity.meeting_point && (
          <Fact icon={Flag} title={activity.meeting_point} divider>
            <AppText variant="muted">{t("activity:facts.meetingPoint")}</AppText>
          </Fact>
        )}
      </View>

      {activity.description.trim() !== "" && (
        <View style={{ gap: space.sm }}>
          <AppText variant="heading">{t("activity:about")}</AppText>
          <AppText>{activity.description}</AppText>
        </View>
      )}

      <View style={[panel, { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg }]}>
        <Avatar name={hostName} size={40} />
        <View style={{ flex: 1 }}>
          <AppText variant="card">{activity.organiser_hidden ? hostName : t("activity:host.by", { name: hostName })}</AppText>
          <AppText variant="muted">{t("activity:host.role")}</AppText>
        </View>
      </View>

      <Seats activity={activity} style={[panel, { padding: space.lg, gap: space.md }]} />
    </View>
  );
}

function Summary({ label, value, note }: { label: string; value: string; note?: string }) {
  const { colors, radius, space } = useTheme();
  const { fontScale } = useWindowDimensions();
  return (
    <View
      accessible
      style={{ flexGrow: 1, flexShrink: 0, flexBasis: TILE * fontScale, padding: space.md, gap: space.xs, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
    >
      <AppText variant="small">{label}</AppText>
      <AppText variant="card" style={{ fontVariant: ["tabular-nums"] }}>{value}</AppText>
      {note !== undefined && <AppText variant="small">{note}</AppText>}
    </View>
  );
}

function Fact({ icon, title, muted = false, divider = false, children }: { icon: Icon; title: string; muted?: boolean; divider?: boolean; children?: ReactNode }) {
  const { colors, fonts, space } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: space.md, paddingHorizontal: space.lg }}>
      <View style={{ paddingTop: space.lg + 2 }}>{createElement(icon, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}</View>
      <View style={{ flex: 1, paddingVertical: space.lg, borderTopWidth: divider ? 1 : 0, borderTopColor: colors.border }}>
        <AppText style={muted ? { color: colors.textMuted } : { fontFamily: fonts.semibold }}>{title}</AppText>
        {children}
      </View>
    </View>
  );
}

/** The seats taken, and the payment note: only the host and confirmed members get one from the API. */
function Seats({ activity, style }: { activity: Activity; style: React.ComponentProps<typeof View>["style"] }) {
  const { t } = useAppTranslation();
  const { colors } = useTheme();
  const left = seatsLeft(activity);
  const role = viewerOf(activity).role.kind;
  const fee =
    activity.payment_note?.trim() ||
    (activity.fee_minor_units <= 0 ? t("activity:side.fee.none") : role === "host" || role === "member" ? null : t("activity:side.fee.afterJoin"));
  return (
    <View accessibilityLabel={t("activity:side.label")} style={style}>
      {fee && <AppText variant="muted">{fee}</AppText>}
      <View style={{ height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: colors.surfaceMuted }}>
        <View style={{ height: 8, borderRadius: 4, width: `${seatShare(activity)}%`, backgroundColor: colors.primary }} />
      </View>
      <AppText variant="muted">
        {activity.waitlist_count > 0
          ? t("activity:side.seatsWaiting", { count: left, waiting: activity.waitlist_count })
          : t("activity:side.seats", { count: left })}
      </AppText>
    </View>
  );
}
