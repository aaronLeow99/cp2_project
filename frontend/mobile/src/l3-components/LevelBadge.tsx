import { View } from "react-native";

import { useTheme } from "../l0-foundations";
import { LEVELS } from "../l0-foundations/level-visual";
import { AppText } from "../l1-controls";
import type { ActivityLevel } from "../lib/activity-facts";
import { useAppTranslation } from "../lib/i18n";

/**
 * The activity's level as text on its gold, the same in both themes, with one to three dots (none
 * for All levels) (ui-spec 7.2). The word is always there: the colour never carries the level alone.
 */
export function LevelBadge({ level }: { level: ActivityLevel }) {
  const { t } = useAppTranslation();
  const { colors, fonts, space } = useTheme();
  const { gold, dots } = LEVELS[level];
  return (
    <View
      style={{
        alignSelf: "flex-start",
        minHeight: 24,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: space.xs / 2,
        borderRadius: 12,
        backgroundColor: colors[gold],
      }}
    >
      <AppText variant="small" style={{ color: colors.onLevel, fontFamily: fonts.semibold }}>{t(`common:levels.${level}`)}</AppText>
      {dots > 0 && (
        <View style={{ flexDirection: "row", gap: 2 }}>
          {Array.from({ length: dots }, (_, index) => (
            <View key={index} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: colors.onLevel }} />
          ))}
        </View>
      )}
    </View>
  );
}
