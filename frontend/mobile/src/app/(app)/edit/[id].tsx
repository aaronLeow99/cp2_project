// Edit an activity, full screen (LAYOUT). A started, cancelled or completed one can no longer change.
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { Notice, Screen } from "../../../l2-compositions";
import { EditForm } from "../../../l4-features/manage/EditForm";
import { useManaged } from "../../../l4-features/manage/use-managed";
import { hostWindow } from "../../../l4-features/manage/window";
import { useAppTranslation } from "../../../lib/i18n";

export default function EditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useAppTranslation();
  const [openedAt] = useState(() => Date.now());
  const { activity, instead } = useManaged(id);
  if (!activity) return instead;
  if (!hostWindow(activity, openedAt).canEdit)
    return (
      <Screen edges={["top", "left", "right", "bottom"]}>
        <Notice message={t("activity:bar.closed")} />
      </Screen>
    );
  return <EditForm key={activity.id} activity={activity} />;
}
