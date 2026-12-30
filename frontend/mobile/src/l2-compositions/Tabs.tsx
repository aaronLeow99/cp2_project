import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";

export type TabItem = { key: string; label: string };

type Props = {
  items: readonly TabItem[];
  value: string;
  onChange: (key: string) => void;
  /** After the last tab, such as the "+" that adds one. */
  trailing?: ReactNode;
  /** The page's own side padding, so the first tab lines up with what is above and below it. */
  inset?: "lg" | "xl";
};

/** A sideways-scrolling row of pill tabs; exactly one is selected. Each pill is 44 dp tall. */
export function Tabs({ items, value, onChange, trailing, inset = "lg" }: Props) {
  const { colors, fonts, space } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: space.sm, paddingHorizontal: space[inset], alignItems: "center" }}
    >
      {items.map((item) => {
        const selected = item.key === value;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(item.key)}
            style={({ pressed }) => ({
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: space.lg,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: selected ? colors.primary : colors.border,
              backgroundColor: selected ? colors.primary : pressed ? colors.primarySoft : colors.surface,
            })}
          >
            <AppText style={{ color: selected ? colors.primaryFg : colors.text, fontFamily: fonts.semibold, fontSize: 14 }}>
              {item.label}
            </AppText>
          </Pressable>
        );
      })}
      {trailing !== undefined && <View>{trailing}</View>}
    </ScrollView>
  );
}
