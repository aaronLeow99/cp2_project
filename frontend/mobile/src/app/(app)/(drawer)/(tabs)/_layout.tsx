// The five main tabs, in the owner's order (2026-12-22): Home, Explore, Create, Notifications and
// Chat. Create is an ordinary tab, not the round middle button (D-14). Icons are Lucide, as in the
// web's navigation; each is imported on its own so Metro does not bundle all 5,000. The bar sits
// above the system gesture area (the tab navigator adds the bottom safe-area inset).
import { Tabs } from "expo-router/js-tabs";
import { Text } from "react-native";
import Bell from "lucide-react-native/icons/bell";
import CirclePlus from "lucide-react-native/icons/circle-plus";
import Compass from "lucide-react-native/icons/compass";
import House from "lucide-react-native/icons/house";
import MessageCircle from "lucide-react-native/icons/message-circle";

import { useAppTranslation } from "../../../../lib/i18n";
import { useTheme } from "../../../../l0-foundations";
import { AppBar } from "../../../../l5-shell/AppBar";

export default function TabLayout() {
  const { t } = useAppTranslation();
  const { colors, fonts } = useTheme();
  return (
    <Tabs
      screenOptions={{
        header: () => <AppBar />,
        sceneStyle: { backgroundColor: colors.bg },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        // One line that shrinks instead of cutting a long name such as "Pemberitahuan".
        tabBarLabel: ({ children, color }) => (
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color, fontFamily: fonts.semibold, fontSize: 11, maxWidth: "100%" }}>
            {children}
          </Text>
        ),
      }}
    >
      <Tabs.Screen
        name="home"
        options={{ title: t("nav:home"), tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="explore"
        options={{ title: t("nav:explore"), tabBarIcon: ({ color, size }) => <Compass color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="create"
        options={{ title: t("nav:create"), tabBarIcon: ({ color, size }) => <CirclePlus color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="notifications"
        options={{ title: t("nav:notifications"), tabBarIcon: ({ color, size }) => <Bell color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="chat"
        options={{ title: t("nav:chat"), tabBarIcon: ({ color, size }) => <MessageCircle color={color} size={size} /> }}
      />
    </Tabs>
  );
}
