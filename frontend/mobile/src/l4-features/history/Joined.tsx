import { formatDateTime } from "@gatherx/i18n/time";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { Button } from "../../l1-controls";
import { Chip, Notice } from "../../l2-compositions";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { useExploreFilters } from "../discovery/browse-store";
import { discoveryApi } from "../discovery/mobile";
import { openActivity } from "../discovery/open-activity";
import { useCategories, useRegions } from "../onboarding/mobile";
import type { HistoryItem } from "../profile/api";
import { useProfileHistory } from "../profile/use-profile";
import { openedFrom } from "../rsvp/attribution";
import { MonthList, MonthRow } from "./MonthList";
import { participated } from "./months";

/** Past activities the user joined or waited for. "Join again" looks for the same kind in the same area. */
export function Joined({ username }: { username: string }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { space } = useTheme();
  const [attendedOnly, setAttendedOnly] = useState(false);
  const [now] = useState(() => Date.now());
  const history = useProfileHistory(username, true);
  const categories = useCategories();
  const regions = useRegions();
  const rows = participated(history.data?.pages.flatMap((page) => page?.items ?? []) ?? [], attendedOnly, now);

  const again = useMutation({
    mutationFn: async (item: HistoryItem) => {
      const category = categories.data?.find(({ id }) => id === item.category_id);
      const areas = (regions.data ?? []).filter(({ level }) => level === "area");
      // The history has only the area's name, and two states may share one.
      const venueArea = (await discoveryApi.detail(item.public_slug))?.venue.area_id;
      const named = areas.filter(({ name }) => name === item.area_name);
      const area = areas.find(({ id }) => id === venueArea) ?? (named.length === 1 ? named[0] : undefined);
      if (!category || !area) throw new Error("Category or area is unavailable");
      return { cat: category.code, area: area.id };
    },
    onSuccess: (choice) => {
      useExploreFilters.setState({ ...choice, when: "any", price: null });
      router.navigate("/explore");
    },
  });

  /** By id: a refetch replaces the row's object while it is being looked up. */
  const isAgain = (item: HistoryItem) => again.variables?.activity_id === item.activity_id;

  return (
    <View style={{ gap: space.lg }}>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("history:outcomeFilter")} style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Chip label={t("history:allOutcomes")} selected={!attendedOnly} onPress={() => setAttendedOnly(false)} />
        <Chip label={t("profile:outcome.attended")} selected={attendedOnly} onPress={() => setAttendedOnly(true)} />
      </View>
      <MonthList
        query={history}
        rows={rows}
        empty={t("history:noParticipation")}
        row={(item) => (
          <MonthRow
            key={item.activity_id}
            title={item.title}
            facts={[formatDateTime(item.starts_at, locale), item.area_name, item.outcome && t(`profile:outcome.${item.outcome}`)].filter(Boolean).join(" · ")}
            onOpen={() => openActivity(item.public_slug, openedFrom("other"))}
            action={
              categories.data?.some(({ id }) => id === item.category_id) && (
                <>
                  <Button
                    variant="outline"
                    label={t("history:joinAgain")}
                    disabled={regions.isPending || (again.isPending && !isAgain(item))}
                    pending={again.isPending && isAgain(item)}
                    onPress={() => again.mutate(item)}
                  />
                  <Notice tone="error" message={again.isError && isAgain(item) ? t("history:joinAgainFailed") : ""} />
                </>
              )
            }
          />
        )}
      />
    </View>
  );
}
