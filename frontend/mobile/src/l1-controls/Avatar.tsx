import { Text, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { initialsOf } from "./initials";

type Props = {
  /** The display name; the avatar shows its initials until profile photos exist. */
  name: string;
  size?: number;
};

/** A round initials badge. Decorative: the control or text beside it carries the name. */
export function Avatar({ name, size = 36 }: Props) {
  const { colors, fonts } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.primarySoft,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Text style={{ color: colors.text, fontFamily: fonts.semibold, fontSize: size * 0.38 }}>{initialsOf(name)}</Text>
    </View>
  );
}
