import { View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";

/** A status or error message that TalkBack announces politely when it appears or changes. */
export function Notice({ message, tone = "info" }: { message: string; tone?: "info" | "error" }) {
  const { colors, radius, space } = useTheme();
  if (message === "") return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: tone === "error" ? colors.danger : colors.border,
        backgroundColor: colors.surfaceMuted,
        padding: space.md,
      }}
    >
      <AppText variant={tone === "error" ? "error" : "body"}>{message}</AppText>
    </View>
  );
}
