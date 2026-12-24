import { Children, type ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";

/** A bordered list with a line between its rows, as on the web's Manage page. */
export function ListPanel({ children }: { children: ReactNode }) {
  const { colors, radius } = useTheme();
  return (
    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      {Children.toArray(children).map((child, index) => (
        <View key={index} style={{ borderTopWidth: index === 0 ? 0 : 1, borderTopColor: colors.border }}>{child}</View>
      ))}
    </View>
  );
}

function ListRow({ children }: { children: ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={{ minHeight: 64, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }}>{children}</View>
  );
}

ListPanel.Row = ListRow;
