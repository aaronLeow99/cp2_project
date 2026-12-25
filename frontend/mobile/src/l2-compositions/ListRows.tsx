import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import type { LucideIcon } from "lucide-react-native";
import { createElement, type ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";
import { PressableScale } from "../l1-controls/PressableScale";
import { SwitchMark } from "../l1-controls/SwitchMark";

type OptionProps = {
  title: string;
  hint?: string;
  selected: boolean;
  /** Another choice is being saved: presses do nothing. */
  busy?: boolean;
  /** Decorative: an icon, or a small picture of the choice. */
  leading?: ReactNode;
  onPress: () => void;
};

/** One choice of a group where exactly one is picked; the picked one has a tick and a stronger edge. */
export function OptionRow({ title, hint, selected, busy = false, leading, onPress }: OptionProps) {
  const { colors, fonts, radius } = useTheme();
  const style = useRowStyle();
  return (
    <PressableScale
      radius={radius.lg}
      accessibilityRole="radio"
      accessibilityLabel={title}
      accessibilityHint={hint}
      accessibilityState={{ checked: selected, busy }}
      onPress={busy || selected ? undefined : onPress}
      style={[style, selected && { borderColor: colors.primary, backgroundColor: colors.surfaceMuted }]}
    >
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText style={{ fontFamily: fonts.semibold }}>{title}</AppText>
        {hint !== undefined && <AppText variant="muted">{hint}</AppText>}
      </View>
      {selected && <Check size={20} strokeWidth={1.75} color={colors.text} />}
    </PressableScale>
  );
}

type Words = { icon: LucideIcon; title: string; hint: string };
/** A row inside a form has no icon, and a line under its title only when it needs one. */
type FormWords = Partial<Words> & Pick<Words, "title">;

function Face({ icon, title, hint, children }: FormWords & { children: ReactNode }) {
  const { colors, fonts } = useTheme();
  return (
    <>
      {icon && createElement(icon, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText style={{ fontFamily: fonts.semibold }}>{title}</AppText>
        {hint !== undefined && <AppText variant="muted">{hint}</AppText>}
      </View>
      {children}
    </>
  );
}

function useRowStyle() {
  const { colors, radius, space } = useTheme();
  return {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  } as const;
}

/** A row that opens another screen: an icon, a title, one line of description and a chevron. */
export function LinkRow({ onPress, ...words }: Words & { onPress: () => void }) {
  const { colors, radius } = useTheme();
  const style = useRowStyle();
  return (
    <PressableScale radius={radius.lg} accessibilityRole="link" accessibilityLabel={`${words.title}, ${words.hint}`} onPress={onPress} style={style}>
      <Face {...words}>
        <ChevronRight size={20} strokeWidth={1.75} color={colors.textMuted} />
      </Face>
    </PressableScale>
  );
}

type SwitchProps = FormWords & { on: boolean; busy?: boolean; disabled?: boolean; onChange: (on: boolean) => void };

/** A setting that is on or off. The whole row is the switch; while it saves, presses do nothing. */
export function SwitchRow({ on, busy = false, disabled = false, onChange, ...words }: SwitchProps) {
  const { radius } = useTheme();
  const style = useRowStyle();
  return (
    <PressableScale
      radius={radius.lg}
      accessibilityRole="switch"
      accessibilityLabel={words.title}
      accessibilityHint={words.hint}
      accessibilityState={{ checked: on, busy, disabled }}
      disabled={disabled}
      onPress={busy ? undefined : () => onChange(!on)}
      containerStyle={{ opacity: disabled ? 0.38 : 1 }}
      style={style}
    >
      <Face {...words}>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <SwitchMark on={on} />
        </View>
      </Face>
    </PressableScale>
  );
}
