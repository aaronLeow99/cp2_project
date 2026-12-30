// "How people will see it", after the web's CreatePreview: the card alone, whatever is filled in so far.
import { formatDay, formatTime } from "@gatherx/i18n/time";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { Sheet } from "../../l2-compositions";
import { ActivityCardFace, useCategoryName } from "../../l3-components/ActivityCard";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { activityTimes, type WebFormValues } from "../../lib/schemas";
import type { Category } from "../onboarding/api";
import { DraftPicture, type DraftPhoto } from "./DraftPhoto";
import { toInstant } from "./publish";
import { usePrice } from "./summary";

type Props = { visible: boolean; values: WebFormValues; category: Category | undefined; areaName: string; photo: DraftPhoto; onClose: () => void };

export function PreviewSheet({ visible, values, category, areaName, photo, onClose }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius } = useTheme();
  const categoryName = useCategoryName()(category);
  const price = usePrice(values);
  const starts = activityTimes(values, toInstant)?.starts_at;
  return (
    <Sheet visible={visible} title={t("activity:create.previewTitle")} onClose={onClose} closeLabel={t("common:close")}>
      <View style={{ overflow: "hidden", borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
        <ActivityCardFace
          picture={<DraftPicture photo={photo} level={values.level} icon={category?.icon} />}
          seed="preview"
          level={values.level}
          icon={category?.icon}
          category={category ? categoryName : ""}
          when={starts ? `${formatDay(starts, locale)} · ${formatTime(starts, locale)}` : ""}
          title={values.title.trim() || t("activity:create.title")}
          place={[areaName, price].filter(Boolean).join(" · ")}
          seats={t("home:card.joined", { confirmed: values.host_plays ? 1 : 0, max: Number.isFinite(values.max_players) ? values.max_players : 0 })}
        />
      </View>
    </Sheet>
  );
}
