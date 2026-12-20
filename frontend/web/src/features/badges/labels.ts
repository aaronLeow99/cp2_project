import { useAppTranslation } from "../../lib/i18n";
import { isCategoryCode, useCategories } from "../activities/api";

// The named milestones in the frozen badges_v1 catalogue.
const MILESTONES = new Map([
  ["attended_5", 5],
  ["attended_10", 10],
  ["attended_25", 25],
  ["attended_50", 50],
  ["category_5", 5],
  ["category_20", 20],
]);

export function useBadgeLabel(needsCategory: boolean) {
  const { t } = useAppTranslation();
  const categories = useCategories(needsCategory);
  return (code: string, categoryId: string | null) => {
    if (code === "attended_1") return t("badges:first");
    const count = MILESTONES.get(code);
    if (!count) return t("badges:generic");
    if (!code.startsWith("category_")) return t("badges:total", { count });
    const category = categories.data?.find(({ id }) => id === categoryId);
    const label =
      category &&
      (isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name);
    return label
      ? t("badges:category", { count, category: label })
      : t("badges:categoryFallback", { count });
  };
}
