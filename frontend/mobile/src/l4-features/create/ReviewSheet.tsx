// "Check before you publish" (LAYOUT: preview before publishing): the card as people will see it, then
// every choice in plain words, after the web's CreatePreview and CreateSummary.
import { formatPrice } from "@gatherx/i18n/format";
import { formatDay, formatTime, formatTimeRange } from "@gatherx/i18n/time";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { Notice, Sheet } from "../../l2-compositions";
import { ActivityCardFace, useCategoryName } from "../../l3-components/ActivityCard";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { activityTimes, feeMinorUnits, type CreateValues } from "../../lib/schemas";
import type { Category } from "../onboarding/api";
import { placeLine, toInstant } from "./publish";

type Props = {
  visible: boolean;
  values: CreateValues;
  category: Category | undefined;
  areaName: string;
  busy: boolean;
  /** Why publishing failed; the sheet stays open. */
  error: string;
  onClose: () => void;
  onPublish: () => void;
};

export function ReviewSheet({ visible, values, category, areaName, busy, error, onClose, onPublish }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius, space } = useTheme();
  const categoryName = useCategoryName()(category);
  const times = activityTimes(values, toInstant);
  const sen = feeMinorUnits(values);
  const price = (sen ? formatPrice(sen, "MYR") : null) ?? t("home:card.free");
  const note = values.paid ? values.payment_note.trim() : "";
  const rows: [string, string][] = [
    [t("activity:create.category"), categoryName],
    [t("activity:create.summary.when"), times ? formatTimeRange(times.starts_at, times.ends_at, locale) : ""],
    [t("activity:create.summary.where"), placeLine(values.venue.trim(), values.address.trim(), areaName)],
    [t("activity:create.summary.spots"), t("activity:create.summary.spotsValue", { min: values.min_players, max: values.max_players, waitlist: values.waitlist })],
    [t("activity:create.summary.level"), t(`common:levels.${values.level}`)],
    [t("activity:create.summary.price"), note ? `${price} · ${note}` : price],
    [t("activity:create.summary.you"), t(values.host_plays ? "activity:create.summary.youPlay" : "activity:create.summary.youHost")],
  ];
  return (
    <Sheet
      visible={visible}
      title={t("activity:create.reviewTitle")}
      onClose={onClose}
      closeLabel={t("activity:create.edit")}
      footer={<Button variant="primary" label={t(busy ? "activity:create.publishing" : "activity:create.publish")} pending={busy} onPress={onPublish} />}
    >
      <AppText variant="label">{t("activity:create.previewTitle")}</AppText>
      <View style={{ overflow: "hidden", borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
        <ActivityCardFace
          seed="preview"
          level={values.level}
          icon={category?.icon}
          category={categoryName}
          when={times ? `${formatDay(times.starts_at, locale)} · ${formatTime(times.starts_at, locale)}` : ""}
          title={values.title.trim()}
          place={[areaName, price].filter(Boolean).join(" · ")}
          seats={t("home:card.joined", { confirmed: values.host_plays ? 1 : 0, max: values.max_players })}
        />
      </View>
      <View style={{ gap: space.sm, paddingVertical: space.md }}>
        {rows.map(([label, value]) => (
          <View key={label} accessible style={{ flexDirection: "row", gap: space.lg }}>
            <AppText variant="muted" style={{ width: 88 }}>{label}</AppText>
            <AppText variant="muted" style={{ flex: 1, color: colors.text }}>{value}</AppText>
          </View>
        ))}
      </View>
      <AppText variant="muted">{t(`activity:invites.${values.visibility ?? "public"}Hint`)}</AppText>
      <Notice tone="error" message={error} />
    </Sheet>
  );
}
