// The browse region picker (ADR 0027, ui-spec 8.1), after the web's BrowseRegionPicker: all of Malaysia,
// a state, or an area of a state. A choice is saved at once, and Home and Explore then show that region.
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { createElement, useState, type ReactNode } from "react";
import { Pressable } from "react-native";

import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, Skeleton } from "../../l1-controls";
import { ErrorState, Notice, Sheet } from "../../l2-compositions";
import { useAllRegions } from "../onboarding/mobile";
import { useSaveSettings } from "../settings/use-settings";
import { regionRows, startState, type RegionLike, type RegionRow } from "./browse-region";
import { useSavedRegion } from "./use-browse-region";

function Row({ label, row, disabled, onPress }: { label: string; row: RegionRow; disabled: boolean; onPress: () => void }) {
  const { colors, fonts, radius, space } = useTheme();
  const { current, opens } = row;
  return (
    <Pressable
      accessibilityRole={opens ? "button" : "radio"}
      accessibilityState={opens ? { selected: current, disabled } : { checked: current, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingHorizontal: space.md,
        borderRadius: radius.md,
        backgroundColor: current ? colors.primarySoft : pressed ? colors.surfaceMuted : "transparent",
      })}
    >
      <AppText style={{ flex: 1, fontFamily: current ? fonts.semibold : fonts.regular }}>{label}</AppText>
      {current && createElement(Check, { size: 16, strokeWidth: 1.75, color: colors.text })}
      {opens && createElement(ChevronRight, { size: 16, strokeWidth: 1.75, color: colors.textMuted })}
    </Pressable>
  );
}

/** Mounted anew each time the sheet opens, so it starts at the saved region's state. */
function RegionList({ regions, saved, saving, onPick }: { regions: readonly RegionLike[]; saved: string | null | undefined; saving: boolean; onPick: (row: RegionRow) => void }) {
  const { t } = useAppTranslation();
  const [stateId, setStateId] = useState(() => startState(saved, regions));
  const label = ({ kind, name }: RegionRow) =>
    kind === "malaysia" ? t("app:region.allMalaysia") : kind === "wholeState" ? t("explore:area.wholeState", { name }) : name;
  return (
    <>
      {stateId !== null && <Button variant="link" label={`‹ ${t("explore:area.back")}`} disabled={saving} onPress={() => setStateId(null)} />}
      {regionRows(saved, regions, stateId).map((row) => (
        <Row key={row.id ?? row.kind} label={label(row)} row={row} disabled={saving} onPress={() => (row.opens ? setStateId(row.id) : onPick(row))} />
      ))}
    </>
  );
}

function BrowseRegionSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useAppTranslation();
  const saved = useSavedRegion();
  const save = useSaveSettings();
  const regions = useAllRegions(visible);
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
      {regions.isPending && [0, 1, 2, 3].map((key) => <Skeleton key={key} style={{ height: 48 }} />)}
      {regions.isError && !regions.data && (
        <ErrorState
          message={t(errorKey(regions.error, "errors:onboarding.regionsFailed"))}
          retryLabel={t("common:retry")}
          busy={regions.isFetching}
          onRetry={() => void regions.refetch()}
        />
      )}
      {regions.data && (
        <RegionList
          regions={regions.data}
          saved={saved}
          saving={save.isPending}
          onPick={(row) => (row.current ? close() : save.save({ browse_region_id: row.id }, { onSuccess: onClose }))}
        />
      )}
    </Sheet>
  );
}

/** `sheet` must be rendered by the screen or bar, not inside a list that the new region replaces. */
export function useBrowseRegionSheet(): { show: () => void; sheet: ReactNode } {
  const [visible, setVisible] = useState(false);
  return { show: () => setVisible(true), sheet: <BrowseRegionSheet visible={visible} onClose={() => setVisible(false)} /> };
}
