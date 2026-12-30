// "Check before you publish" (LAYOUT: preview before publishing): every choice in plain words, after the
// web's CreateSummary, and the press that publishes. PreviewSheet shows the card.
import { formatTimeRange } from "@gatherx/i18n/time";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { Notice, Sheet } from "../../l2-compositions";
import { useCategoryName } from "../../l3-components/ActivityCard";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { activityTimes, type WebFormValues } from "../../lib/schemas";
import type { Category } from "../onboarding/api";
import { AddressConflict } from "./AddressConflict";
import { useTagCatalogue } from "./api";
import { placeLine, toInstant, type SavedVenue } from "./publish";
import { usePrice } from "./summary";

type Props = {
  visible: boolean;
  values: WebFormValues;
  category: Category | undefined;
  areaName: string;
  busy: boolean;
  /** Why publishing failed; the sheet stays open. */
  error: string;
  /** Set when it was the photo that failed: the host may publish without it. */
  onWithoutPhoto?: () => void;
  /** The place's name is saved with another address: the host answers before anything is published. */
  conflict: SavedVenue | null;
  onUseSaved: (venue: SavedVenue) => void;
  onRename: () => void;
  onClose: () => void;
  onPublish: () => void;
};

export function ReviewSheet({ visible, values, category, areaName, busy, error, onWithoutPhoto, conflict, onUseSaved, onRename, onClose, onPublish }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, space } = useTheme();
  const categoryName = useCategoryName()(category);
  const times = activityTimes(values, toInstant);
  const price = usePrice(values);
  const note = values.paid ? values.payment_note.trim() : "";
  const meetingPoint = values.meeting_point.trim();
  const catalogue = useTagCatalogue(values.tags.length > 0).data;
  const tags = values.tags.map((code) => catalogue?.find((tag) => tag.code === code)?.labels[locale] ?? code).join(", ");
  const rows: [string, string][] = [
    [t("activity:create.category"), categoryName],
    [t("activity:create.summary.tags"), tags],
    [t("activity:create.summary.when"), times ? formatTimeRange(times.starts_at, times.ends_at, locale) : ""],
    [t("activity:create.summary.where"), placeLine(values.venue.trim(), values.address.trim(), areaName)],
    [t("activity:create.meetingPoint"), meetingPoint],
    [t("activity:create.summary.spots"), t("activity:create.summary.spotsValue", { min: values.min_players, max: values.max_players, waitlist: values.waitlist })],
    [t("activity:create.summary.level"), t(`common:levels.${values.level}`)],
    [t("activity:create.teams"), values.teams_enabled ? t("activity:create.summary.teams") : ""],
    [t("activity:create.summary.price"), note ? `${price} · ${note}` : price],
    [t("activity:create.summary.you"), t(values.host_plays ? "activity:create.summary.youPlay" : "activity:create.summary.youHost")],
  ];
  return (
    <Sheet
      visible={visible}
      title={t("activity:create.reviewTitle")}
      onClose={onClose}
      closeLabel={t("activity:create.edit")}
      footer={
        conflict ? (
          <AddressConflict venue={conflict} onUse={() => onUseSaved(conflict)} onRename={onRename} />
        ) : (
          <>
            <Notice tone="error" message={error} />
            <Button variant="primary" label={t(busy ? "activity:create.publishing" : "activity:create.publish")} pending={busy} onPress={onPublish} />
            {onWithoutPhoto && <Button variant="outline" label={t("activity:create.photo.publishWithout")} onPress={onWithoutPhoto} />}
          </>
        )
      }
    >
      <AppText variant="card">{values.title.trim()}</AppText>
      <View style={{ gap: space.sm, paddingVertical: space.sm }}>
        {/* An optional answer that was left empty has no row. */}
        {rows.filter(([, value]) => value !== "").map(([label, value]) => (
          <View key={label} accessible style={{ flexDirection: "row", gap: space.lg }}>
            <AppText variant="muted" style={{ width: 88 }}>{label}</AppText>
            <AppText variant="muted" style={{ flex: 1, color: colors.text }}>{value}</AppText>
          </View>
        ))}
      </View>
      <AppText variant="muted">{t(`activity:invites.${values.visibility ?? "public"}Hint`)}</AppText>
    </Sheet>
  );
}
