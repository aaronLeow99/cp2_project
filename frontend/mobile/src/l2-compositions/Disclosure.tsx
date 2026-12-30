import ChevronDown from "lucide-react-native/icons/chevron-down";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";
import { PressableScale } from "../l1-controls/PressableScale";

type Props = { title: string; open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode };

/** Optional fields, folded away until someone wants them (ui-spec 9). The caller keeps the open state. */
export function Disclosure({ title, open, onOpenChange, children }: Props) {
  const { colors, radius, space } = useTheme();
  return (
    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <PressableScale
        radius={radius.lg}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        onPress={() => onOpenChange(!open)}
        style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm }}
      >
        <AppText variant="label" style={{ flex: 1 }}>{title}</AppText>
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
          <ChevronDown size={20} strokeWidth={1.75} color={colors.textMuted} />
        </View>
      </PressableScale>
      {open && <View style={{ gap: space.xl, paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.lg }}>{children}</View>}
    </View>
  );
}
