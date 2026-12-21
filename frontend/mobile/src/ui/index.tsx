// The small UI kit of the Android app (A1.01, docs/plans/a1.01.md decision 8).
import { View, type ViewProps } from "react-native";

import { useTheme } from "../theme";

export { AppText, type TextVariant } from "./AppText";
export { Button, type ButtonVariant } from "./Button";
export { Card } from "./Card";
export { Chip, CheckRow } from "./Choice";
export { FormTextField } from "./FormTextField";
export { Loading } from "./Loading";
export { Notice } from "./Notice";
export { Screen } from "./Screen";
export { Select, type SelectOption } from "./Select";
export { Sheet } from "./Sheet";
export { TextField } from "./TextField";

/** Children side by side, wrapping onto new lines. */
export function Row({ style, ...props }: ViewProps) {
  const { space } = useTheme();
  return <View {...props} style={[{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }, style]} />;
}
