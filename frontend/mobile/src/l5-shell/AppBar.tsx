// The top bar of the main tabs, after the web's phone top bar: the account avatar on the left
// opens the drawer, the GatherX wordmark sits in the middle. The drawer also opens by a swipe from
// the left edge; the avatar is the way for TalkBack and for anyone whose system back gesture is on
// that edge.
import { useNavigation } from "expo-router";
import type { DrawerNavigationProp } from "expo-router/drawer";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMe } from "../l4-features/auth/use-me";
import { useAppTranslation } from "../lib/i18n";
import { useTheme } from "../l0-foundations";
import { AppText, Avatar, IconButton } from "../l1-controls";

export const APP_BAR_HEIGHT = 56;

export function AppBar() {
  const { t } = useAppTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<DrawerNavigationProp<Record<string, undefined>>>("/(app)/(drawer)");
  const name = useMe().data?.display_name ?? "";
  return (
    <View
      style={{
        paddingTop: insets.top,
        paddingHorizontal: 4,
        backgroundColor: colors.bg,
      }}
    >
      <View style={{ height: APP_BAR_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <IconButton accessibilityLabel={t("nav:account")} onPress={() => navigation.openDrawer()}>
          <Avatar name={name} />
        </IconButton>
        <AppText variant="title" accessibilityRole="header" style={{ fontSize: 22 }}>
          GatherX
        </AppText>
        <View style={{ width: 48 }} />
      </View>
    </View>
  );
}
