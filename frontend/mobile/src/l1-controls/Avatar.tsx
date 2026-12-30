import { Image, Text, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { initialsOf } from "./initials";

type Props = {
  /** The display name; its initials show when there is no picture. */
  name: string;
  /** The profile picture, once it is loaded. */
  uri?: string | null;
  size?: number;
};

/**
 * A round picture, or a badge with the initials. Decorative: the control or text beside it carries the name.
 * The initials belong to the circle, so they keep its size when the phone's text is larger.
 */
export function Avatar({ name, uri, size = 36 }: Props) {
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
        overflow: "hidden",
      }}
    >
      {uri ? <Image source={{ uri }} style={{ width: size, height: size }} /> : <Text allowFontScaling={false} style={{ color: colors.text, fontFamily: fonts.semibold, fontSize: size * 0.38 }}>{initialsOf(name)}</Text>}
    </View>
  );
}
