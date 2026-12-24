// The top bar of the main tabs, after the web's phone top bar: the account avatar on the left
// opens the drawer, then the GatherX wordmark, and on Home the home area at the right (shown, not
// changed here). The drawer also opens by a swipe from
// the left edge; the avatar is the way for TalkBack and for anyone whose system back gesture is on
// that edge.
import { useNavigation } from "expo-router";
import type { DrawerNavigationProp } from "expo-router/drawer";
import MapPin from "lucide-react-native/icons/map-pin";
import { createElement } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMe } from "../l4-features/auth/use-me";
import { areaLabelText } from "../l4-features/discovery/area-label";
import { useAreaFilter } from "../l4-features/discovery/mobile";
import { useAppTranslation } from "../lib/i18n";
import { useTheme } from "../l0-foundations";
import { AppText, Avatar, IconButton } from "../l1-controls";

export const APP_BAR_HEIGHT = 56;

export function AppBar({ showArea = false }: { showArea?: boolean }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<DrawerNavigationProp<Record<string, undefined>>>("/(app)/(drawer)");
  const name = useMe().data?.display_name ?? "";
  const area = useAreaFilter(null).label;
  return (
    <View
      style={{
        paddingTop: insets.top,
        paddingHorizontal: 4,
        backgroundColor: colors.bg,
      }}
    >
      <View style={{ height: APP_BAR_HEIGHT, flexDirection: "row", alignItems: "center", gap: space.xs }}>
        <IconButton accessibilityLabel={t("nav:account")} onPress={() => navigation.openDrawer()}>
          <Avatar name={name} />
        </IconButton>
        <AppText variant="heading" maxFontSizeMultiplier={1.3} style={{ flex: 1 }}>GatherX</AppText>
        {showArea && (
          <View
            accessible
            accessibilityLabel={`${t("home:regionLabel")}: ${areaLabelText(area, t, true)}`}
            style={{ maxWidth: "44%", flexDirection: "row", alignItems: "center", gap: space.xs, paddingRight: space.md }}
          >
            {createElement(MapPin, { size: 16, strokeWidth: 1.75, color: colors.text })}
            <AppText variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>{areaLabelText(area, t)}</AppText>
          </View>
        )}
      </View>
    </View>
  );
}
