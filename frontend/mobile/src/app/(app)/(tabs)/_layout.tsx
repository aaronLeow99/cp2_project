// The bottom tabs: For You (A1.03a), Explore and Account. Create and Chat join with A1.04 and A1.05.
// Icons are Lucide, as in the web's navigation (owner decision, 2026-12-21); each is imported on
// its own so Metro does not bundle all 5,000.
import { Tabs } from "expo-router/js-tabs";
import Compass from "lucide-react-native/icons/compass";
import House from "lucide-react-native/icons/house";
import User from "lucide-react-native/icons/user";

import { useAppTranslation } from "../../../lib/i18n";
import { useTheme } from "../../../l0-foundations";

export default function TabLayout() {
  const { t } = useAppTranslation();
  const { colors, fonts } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: fonts.semibold },
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: colors.bg },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 12 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t("nav:forYou"), tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="explore"
        options={{ title: t("nav:explore"), tabBarIcon: ({ color, size }) => <Compass color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: t("nav:account"), tabBarIcon: ({ color, size }) => <User color={color} size={size} /> }}
      />
    </Tabs>
  );
}
