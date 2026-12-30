import { View, type ViewProps } from "react-native";

import { useTheme } from "../l0-foundations";

/** Children side by side, wrapping onto new lines. */
export function Row({ style, ...props }: ViewProps) {
  const { space } = useTheme();
  return <View {...props} style={[{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }, style]} />;
}
