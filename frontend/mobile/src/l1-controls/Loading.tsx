import { ActivityIndicator, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "./AppText";

/** A spinner with its text; `fill` centres it in the whole screen. */
export function Loading({ label, fill = false }: { label: string; fill?: boolean }) {
  const { colors, space } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        { alignItems: "center", gap: space.sm, padding: space.lg },
        fill && { flex: 1, justifyContent: "center", backgroundColor: colors.bg },
      ]}
    >
      <ActivityIndicator color={colors.text} />
      <AppText variant="muted">{label}</AppText>
    </View>
  );
}
