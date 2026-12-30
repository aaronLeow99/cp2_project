// The browse region picker (ADR 0027, ui-spec 8.1), after the web's BrowseRegionPicker: all of Malaysia,
// a state, or an area of a state. A choice is saved at once, and Home and Explore then show that region.
import { useState, type ReactNode } from "react";

import { useAppTranslation } from "../../lib/i18n";
import { Notice, Sheet } from "../../l2-compositions";
import { useSaveSettings } from "../settings/use-settings";
import { RegionChoices } from "./RegionChoices";
import { useSavedRegion } from "./use-browse-region";

function BrowseRegionSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useAppTranslation();
  const saved = useSavedRegion();
  const save = useSaveSettings();
  const close = () => {
    if (save.isPending) return;
    save.reset();
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      title={t("app:region.title")}
      onClose={close}
      closeLabel={t("common:close")}
      footer={<Notice tone="error" message={save.isError ? t("errors:settings.saveFailed") : ""} />}
    >
      <RegionChoices
        forBrowsing
        visible={visible}
        saved={saved}
        disabled={save.isPending}
        onPick={(row) => (row.current ? close() : save.save({ browse_region_id: row.id }, { onSuccess: onClose }))}
      />
    </Sheet>
  );
}

/** `sheet` must be rendered by the screen or bar, not inside a list that the new region replaces. */
export function useBrowseRegionSheet(): { show: () => void; sheet: ReactNode } {
  const [visible, setVisible] = useState(false);
  return { show: () => setVisible(true), sheet: <BrowseRegionSheet visible={visible} onClose={() => setVisible(false)} /> };
}
