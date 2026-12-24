// The area picker of the browse lists, after the web's AreaPicker: states first, then the areas of
// one state; "All areas" and "All of <state>" are choices too.
import { useState } from "react";
import { Pressable } from "react-native";

import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { Sheet } from "../../l2-compositions";
import { byOrder, type RegionLike } from "./area-filter";
import { ALL_AREAS } from "./explore-filters";

type Props = {
  visible: boolean;
  regions: readonly RegionLike[];
  selected: string;
  onSelect: (value: string) => void;
  onClose: () => void;
};

function Row({ label, current, next, onPress }: { label: string; current: boolean; next?: boolean; onPress: () => void }) {
  const { colors, fonts, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole={next ? "button" : "radio"}
      accessibilityState={next ? undefined : { checked: current }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: space.md,
        borderRadius: radius.md,
        backgroundColor: current ? colors.primarySoft : pressed ? colors.surfaceMuted : "transparent",
      })}
    >
      <AppText style={current ? { fontFamily: fonts.semibold } : undefined}>{label}</AppText>
      {next ? <AppText variant="muted">›</AppText> : null}
    </Pressable>
  );
}

export function AreaSheet({ visible, regions, selected, onSelect, onClose }: Props) {
  const { t } = useAppTranslation();
  const [stateId, setStateId] = useState<string | null>(null);
  const state = stateId ? regions.find((region) => region.id === stateId) : undefined;
  const states = regions.filter((region) => region.level === "state").sort(byOrder);
  const areas = state ? regions.filter((region) => region.parent_id === state.id).sort(byOrder) : [];
  const close = () => {
    setStateId(null);
    onClose();
  };
  const pick = (value: string) => {
    onSelect(value);
    close();
  };
  return (
    <Sheet visible={visible} title={t("explore:area.choose")} onClose={close} closeLabel={t("common:close")}>
      {!state ? (
        <>
          <Row label={t("explore:area.all")} current={selected === ALL_AREAS} onPress={() => pick(ALL_AREAS)} />
          {states.map((item) => (
            <Row key={item.id} label={item.name} current={false} next onPress={() => setStateId(item.id)} />
          ))}
        </>
      ) : (
        <>
          <Button variant="link" label={`‹ ${t("explore:area.back")}`} onPress={() => setStateId(null)} />
          <AppText variant="label">{state.name}</AppText>
          <Row label={t("explore:area.wholeState", { name: state.name })} current={selected === state.id} onPress={() => pick(state.id)} />
          {areas.map((area) => (
            <Row key={area.id} label={area.name} current={selected === area.id} onPress={() => pick(area.id)} />
          ))}
        </>
      )}
    </Sheet>
  );
}
