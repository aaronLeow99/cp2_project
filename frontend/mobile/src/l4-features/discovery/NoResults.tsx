// Nothing matches: which filter to take away, with what is found then (ui-spec 11), after the web's
// ActivityResults. With nothing to take away, the region is empty, and another one is the way out.
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { EmptyState } from "../../l2-compositions";
import { useAppTranslation } from "../../lib/i18n";
import { emptyAdvice, type ActivityFilters } from "./explore-filters";
import { useActivityCounts } from "./mobile";

/** One filter, or the search, that could be taken away, and the list without it. */
export type Removal = { name: string; request: ActivityFilters; remove: () => void };

type Props = { region: string; removals: readonly Removal[]; onClear: () => void; onRegion: () => void };

export function NoResults({ region, removals, onClear, onRegion }: Props) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const counts = useActivityCounts(removals.map(({ request }) => request));
  const found = counts.map(({ data }) => data);
  const advice = emptyAdvice(found, counts.some(({ isPending }) => isPending));

  if (advice === "region")
    return (
      <EmptyState message={t("explore:none.region", { region })}>
        <Button variant="outline" label={t("app:region.change")} onPress={onRegion} />
      </EmptyState>
    );
  return (
    <EmptyState message={t("explore:empty")}>
      {typeof advice === "object" && (
        <View accessibilityLabel={t("explore:none.advice")} style={{ gap: space.sm, alignItems: "center" }}>
          {advice.remove.map((index) => {
            const { name, remove } = removals[index];
            const count = found[index] ?? 0;
            return <Button key={name} variant="outline" label={t(count === 1 ? "explore:none.withoutOne" : "explore:none.withoutMany", { name, count })} onPress={remove} />;
          })}
        </View>
      )}
      {advice === "several" && <AppText variant="muted" style={{ textAlign: "center" }}>{t("explore:none.several")}</AppText>}
      {(advice === "several" || advice === "unknown") && <Button variant="outline" label={t("explore:chosen.clear")} onPress={onClear} />}
    </EmptyState>
  );
}
