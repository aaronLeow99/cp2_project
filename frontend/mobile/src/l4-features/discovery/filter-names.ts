// What each filter in use is called: on its button, on its pill and in the advice of an empty result.
import { formatPrice } from "@gatherx/i18n/format";
import { formatDay } from "@gatherx/i18n/time";

import { useAppTranslation, useLocale } from "../../lib/i18n";
import { DATE_PRESETS, dayStart, type ExploreFilters, type FilterKey } from "./explore-filters";

/** A name for each filter that is in use. */
export type FilterNames = Partial<Record<FilterKey, string>>;

/** "Up to RM 10", for a limit in sen. */
export function usePriceLimit(): (limit: number) => string {
  const { t } = useAppTranslation();
  return (limit) => t("explore:price.upTo", { price: formatPrice(limit, "MYR") });
}

/** `category` is the chosen category's name; without one, `cat` has no name. */
export function useFilterNames({ date, level, weekend, time, price, seats }: ExploreFilters, category: string | undefined): FilterNames {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const upTo = usePriceLimit();
  const preset = DATE_PRESETS.find((name) => name === date);
  const names: FilterNames = {};
  if (category) names.cat = category;
  if (date) names.date = preset ? t(`explore:when.${preset}`) : formatDay(dayStart(date), locale);
  if (level) names.level = t(`common:levels.${level}`);
  if (weekend) names.weekend = t("explore:when.weekend");
  if (time) names.time = t(`explore:time.${time}`);
  if (price) names.price = price === "free" ? t("explore:price.free") : upTo(price);
  if (seats) names.seats = t("explore:seats.pill", { count: seats });
  return names;
}
