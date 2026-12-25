import { formatDateTime } from "@gatherx/i18n/time";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { Button } from "../../l1-controls";
import { Chip } from "../../l2-compositions";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { useExploreFilters } from "../discovery/browse-store";
import { openActivity } from "../discovery/open-activity";
import { useCategories } from "../onboarding/mobile";
import { useProfileHistory } from "../profile/use-profile";
import { openedFrom } from "../rsvp/attribution";
import { MonthList, MonthRow } from "./MonthList";
import { participated } from "./months";

/** Past activities the user joined or waited for. "Join again" looks for the same kind in the browse region. */
export function Joined({ username }: { username: string }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { space } = useTheme();
  const [attendedOnly, setAttendedOnly] = useState(false);
  const [now] = useState(() => Date.now());
  const history = useProfileHistory(username, true);
  const categories = useCategories();
  const rows = participated(history.data?.pages.flatMap((page) => page?.items ?? []) ?? [], attendedOnly, now);

  const again = (cat: string) => {
    useExploreFilters.setState({ cat, when: "any", price: null });
    router.navigate("/explore");
  };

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
        row={(item) => {
          const category = categories.data?.find(({ id }) => id === item.category_id);
          return (
            <MonthRow
              key={item.activity_id}
              title={item.title}
              facts={[formatDateTime(item.starts_at, locale), item.area_name, item.outcome && t(`profile:outcome.${item.outcome}`)].filter(Boolean).join(" · ")}
              onOpen={() => openActivity(item.public_slug, openedFrom("other"))}
              action={category && <Button variant="outline" label={t("history:joinAgain")} onPress={() => again(category.code)} />}
            />
          );
        }}
      />
    </View>
  );
}
