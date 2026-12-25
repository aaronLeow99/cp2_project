// The list of regions in a sheet: the states, then the areas of one state. The browse region and the
// location on the profile (ADR 0027) are both chosen from it.
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { createElement, useState } from "react";
import { Pressable } from "react-native";

import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, Skeleton } from "../../l1-controls";
import { ErrorState } from "../../l2-compositions";
import { useAllRegions } from "../onboarding/mobile";
import { regionRows, startState, type RegionLike, type RegionRow } from "./browse-region";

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

type Props = {
  saved: string | null | undefined;
  /** Also offers all of Malaysia (`id` null), and calls a state "All of Selangor". */
  forBrowsing?: boolean;
  disabled?: boolean;
  onPick: (row: RegionRow) => void;
};

/** Mounted anew each time its sheet opens, so it starts at the saved region's state. */
function RegionList({ regions, saved, forBrowsing = false, disabled = false, onPick }: Props & { regions: readonly RegionLike[] }) {
  const { t } = useAppTranslation();
  const [stateId, setStateId] = useState(() => startState(saved, regions));
  const label = ({ kind, name }: RegionRow) =>
    kind === "malaysia" ? t("app:region.allMalaysia") : kind === "wholeState" && forBrowsing ? t("explore:area.wholeState", { name }) : name;
  return (
    <>
      {stateId !== null && <Button variant="link" label={`‹ ${t("explore:area.back")}`} disabled={disabled} onPress={() => setStateId(null)} />}
      {regionRows(saved, regions, stateId)
        .filter(({ kind }) => forBrowsing || kind !== "malaysia")
        .map((row) => (
          <Row key={row.id ?? row.kind} label={label(row)} row={row} disabled={disabled} onPress={() => (row.opens ? setStateId(row.id) : onPick(row))} />
        ))}
    </>
  );
}

export function RegionChoices({ visible, ...props }: Props & { visible: boolean }) {
  const { t } = useAppTranslation();
  const regions = useAllRegions(visible);
  if (regions.data) return <RegionList regions={regions.data} {...props} />;
  if (regions.isError)
    return (
      <ErrorState
        message={t(errorKey(regions.error, "errors:onboarding.regionsFailed"))}
        retryLabel={t("common:retry")}
        busy={regions.isFetching}
        onRetry={() => void regions.refetch()}
      />
    );
  return [0, 1, 2, 3].map((key) => <Skeleton key={key} style={{ height: 48 }} />);
}
