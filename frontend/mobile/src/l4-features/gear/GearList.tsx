// The gear checklist on the activity page, after the web's GearListPanel without the host's tools
// (those belong to the Manage page). Personal items have a check of the viewer's own; a shared item
// is brought by one person (INV-28).
import { useEffect, useRef } from "react";
import { AppState, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Skeleton } from "../../l1-controls";
import { CheckRow, ErrorState, Notice } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { useGear, useGearMutation, type GearItem } from "./api";

const LOOK_MS = 400;
/** A changed name counts as seen after about 1.6 s on screen, as on the web. */
const LOOKS = 4;
const MAX_WAIT = 2 ** 31 - 1;

/** "Modified": the host renamed an item this viewer has claimed. It goes once they have seen it. */
function Modified({ item, activityId }: { item: GearItem; activityId: string }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const { height } = useWindowDimensions();
  const { mutate } = useGearMutation(activityId);
  const badge = useRef<View>(null);
  useEffect(() => {
    let looks = 0;
    const timer = setInterval(() => {
      badge.current?.measureInWindow((_x, y, _width, size) => {
        looks = AppState.currentState === "active" && size > 0 && y >= 0 && y + size <= height ? looks + 1 : 0;
        if (looks < LOOKS) return;
        clearInterval(timer);
        mutate({ action: "seen", itemId: item.id, version: item.label_version });
      });
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [height, item.id, item.label_version, mutate]);
  return (
    <View ref={badge} collapsable={false} style={{ alignSelf: "flex-start", paddingHorizontal: space.sm, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}>
      <AppText variant="small" style={{ color: colors.text }}>{t("activity:gear.modified")}</AppText>
    </View>
  );
}

export function GearList({ activity, offerUntil }: { activity: Activity; offerUntil: string | null }) {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const { data, isPending, isError, isFetching, refetch } = useGear(activity.id);
  const mutation = useGearMutation(activity.id);

  // What the viewer may do changes at the start, at the end and when an offer runs out.
  useEffect(() => {
    const now = Date.now();
    const timers = [activity.starts_at, activity.ends_at, offerUntil]
      .map((time) => Date.parse(time ?? "") - now)
      .filter((wait) => wait > 0 && wait < MAX_WAIT)
      .map((wait) => setTimeout(() => void refetch(), wait));
    return () => timers.forEach(clearTimeout);
  }, [activity.starts_at, activity.ends_at, offerUntil, refetch]);

  if (isPending) return <Skeleton style={{ height: 120, borderRadius: radius.lg }} />;
  if (isError && !data)
    return <ErrorState message={t("activity:gear.failure")} retryLabel={t("common:retry")} busy={isFetching} onRetry={() => void refetch()} />;
  if (!data || data.items.length === 0) return null;
  const personal = data.items.filter(({ kind }) => kind === "personal");
  const acting = mutation.isPending && mutation.variables.action !== "seen" ? mutation.variables.itemId : null;
  return (
    <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <AppText variant="heading">{t("activity:gear.title")}</AppText>
      {personal.length > 0 && (
        <AppText variant="muted">{t("activity:gear.checked", { checked: personal.filter(({ checked }) => checked).length, total: personal.length })}</AppText>
      )}
      {!data.can_use && !data.can_manage && <AppText variant="muted">{t("activity:gear.readOnly")}</AppText>}
      {data.items.map((item) =>
        item.kind === "personal" ? (
          <CheckRow
            key={item.id}
            label={item.label}
            checked={item.checked}
            disabled={!data.can_use || acting !== null}
            onPress={() => mutation.mutate({ action: item.checked ? "uncheck" : "check", itemId: item.id })}
          />
        ) : (
          <View key={item.id} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText>{item.label}</AppText>
              <AppText variant="muted">{item.claimant_name ? t("activity:gear.claimant", { name: item.claimant_name }) : t("activity:gear.shared")}</AppText>
              {item.modified && <Modified key={item.label_version} item={item} activityId={activity.id} />}
            </View>
            {data.can_use && (item.claimed_by_me || !item.claimant_name) && (
              <Button
                variant="outline"
                label={t(item.claimed_by_me ? "activity:gear.release" : "activity:gear.claim")}
                accessibilityLabel={`${t(item.claimed_by_me ? "activity:gear.release" : "activity:gear.claim")}: ${item.label}`}
                pending={acting === item.id}
                disabled={acting !== null && acting !== item.id}
                onPress={() => mutation.mutate({ action: item.claimed_by_me ? "release" : "claim", itemId: item.id })}
              />
            )}
          </View>
        ),
      )}
      <Notice tone="error" message={mutation.isError ? t(errorKey(mutation.error, "activity:gear.failure")) : ""} />
    </View>
  );
}
