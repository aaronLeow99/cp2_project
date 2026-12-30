import { formatDateTime } from "@gatherx/i18n/time";
import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { discoveryApi } from "../discovery/mobile";
import { useHostAgain } from "./use-host-again";
import { MonthList, MonthRow } from "./MonthList";

/** The activities the user hosts: those to come, then the earlier ones, which can be hosted again. */
export function Hosted({ userId }: { userId: string }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const [cutoff] = useState(() => new Date().toISOString());
  const again = useHostAgain(userId);
  return (
    <View style={{ gap: space.xl }}>
      <Button variant="primary" accessibilityRole="link" label={t("nav:create")} onPress={() => router.navigate("/create")} />
      <Period cutoff={cutoff} upcoming />
      <Period
        cutoff={cutoff}
        upcoming={false}
        action={(activity) =>
          activity.status !== "draft" && (
            <Button
              variant="outline"
              label={t("history:hostAgain")}
              pending={again.preparing === activity.id}
              disabled={again.preparing !== null && again.preparing !== activity.id}
              onPress={() => again.start(activity)}
            />
          )
        }
      />
      {again.sheet}
    </View>
  );
}

function Period({ cutoff, upcoming, action }: { cutoff: string; upcoming: boolean; action?: (activity: Activity) => React.ReactNode }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { space } = useTheme();
  const hosted = useInfiniteQuery({
    queryKey: ["activities", "hosted", upcoming, cutoff],
    queryFn: ({ pageParam, signal }) => discoveryApi.list({ mine: true, ...(upcoming ? { from_at: cutoff } : { until_at: cutoff }) }, 20, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  // One that has started but not ended is in both answers; it belongs to the earlier ones.
  const rows = (hosted.data?.pages.flatMap((page) => page.items) ?? []).filter(({ starts_at }) => Date.parse(starts_at) >= Date.parse(cutoff) === upcoming);
  return (
    <View style={{ gap: space.md }}>
      <AppText variant="heading">{t(upcoming ? "history:notStarted" : "history:earlier")}</AppText>
      <MonthList
        query={hosted}
        rows={rows}
        empty={t("activity:manage.emptyHosted")}
        row={(activity) => (
          <MonthRow
            key={activity.id}
            title={activity.title}
            facts={`${formatDateTime(activity.starts_at, locale)} · ${t(`activity:manage.activityStatus.${activity.status}`)}`}
            onOpen={() => router.push({ pathname: "/manage/[id]", params: { id: activity.id } })}
            action={action?.(activity)}
          />
        )}
      />
    </View>
  );
}
