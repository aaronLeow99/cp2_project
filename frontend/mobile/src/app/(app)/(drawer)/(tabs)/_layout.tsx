// The five main tabs, in the owner's order (2026-12-22): Home, Explore, Create, Notifications and
// Chat. A 64 dp glass bar over the page (ui-spec 8.1): each page is one blur target, and leaves room
// for the bar at its end (`useBottomTabBarHeight`). The bar hides while the keyboard is open.
// Notifications is labelled "Alerts" so it fits; its accessible name stays "Notifications".
import { BlurTargetView } from "expo-blur";
import { Tabs } from "expo-router/js-tabs";
import { createRef, useState, type ReactNode, type RefObject } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../../../../l0-foundations";
import { BellIcon, ChatIcon, CompassIcon, HouseIcon, PlusIcon } from "../../../../l0-foundations/coolicons";
import { GlassBar } from "../../../../l2-compositions";
import { useUnreadChats } from "../../../../l4-features/chat/use-chats";
import { useUnreadNotifications } from "../../../../l4-features/notifications/use-notifications";
import { AppBar } from "../../../../l5-shell/AppBar";
import { useAppTranslation } from "../../../../lib/i18n";

const BAR = 64;

/** A tab's icon with a teal dot when something in it is unread; the tab's name says it in words. */
function WithDot({ on, children }: { on: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View>
      {children}
      {on && <View style={{ position: "absolute", top: -1, right: -3, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.teal }} />}
    </View>
  );
}

export default function TabLayout() {
  const { t } = useAppTranslation();
  const { colors, fonts } = useTheme();
  const insets = useSafeAreaInsets();
  const unreadChats = useUnreadChats();
  const unread = useUnreadNotifications();
  // One blur target per page: the bar blurs the page that is showing.
  const [targets] = useState(() => new Map<string, RefObject<View | null>>());
  const target = (route: string) => {
    const known = targets.get(route) ?? createRef<View>();
    targets.set(route, known);
    return known;
  };
  return (
    <Tabs
      screenLayout={({ route, children }) => (
        <BlurTargetView ref={target(route.name)} style={{ flex: 1, backgroundColor: colors.bg }}>
          {children}
        </BlurTargetView>
      )}
      screenOptions={({ route }) => ({
        header: () => <AppBar showRegion={route.name === "home" || route.name === "explore"} />,
        sceneStyle: { backgroundColor: colors.bg },
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          position: "absolute",
          height: BAR + insets.bottom,
          borderTopWidth: 0,
          elevation: 0,
          backgroundColor: "transparent",
        },
        tabBarBackground: () => <GlassBar target={target(route.name)} style={{ flex: 1 }} />,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarItemStyle: { height: BAR, paddingVertical: 6 },
        tabBarIconStyle: { marginBottom: 4 },
        // One line that shrinks instead of cutting a long name.
        tabBarLabel: ({ children, color }) => (
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={1.3}
            style={{ color, fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, maxWidth: "100%" }}
          >
            {children}
          </Text>
        ),
      })}
    >
      <Tabs.Screen name="home" options={{ title: t("app:tabs.home"), tabBarIcon: ({ color }) => <HouseIcon color={color} /> }} />
      <Tabs.Screen name="explore" options={{ title: t("nav:explore"), tabBarIcon: ({ color }) => <CompassIcon color={color} /> }} />
      <Tabs.Screen
        name="create"
        // A full screen of its own, with a close button (LAYOUT).
        options={{ title: t("nav:create"), headerShown: false, tabBarStyle: { display: "none" }, tabBarIcon: ({ color }) => <PlusIcon color={color} /> }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: t("app:tabs.notifications"),
          tabBarAccessibilityLabel: unread > 0 ? `${t("nav:notifications")}, ${t("notifications:bell", { count: unread })}` : t("nav:notifications"),
          tabBarIcon: ({ color }) => (
            <WithDot on={unread > 0}>
              <BellIcon color={color} />
            </WithDot>
          ),
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{
          title: t("nav:chat"),
          tabBarAccessibilityLabel: unreadChats ? `${t("nav:chat")}, ${t("chat:nav.newMessages")}` : undefined,
          tabBarIcon: ({ color }) => (
            <WithDot on={unreadChats}>
              <ChatIcon color={color} />
            </WithDot>
          ),
        }}
      />
    </Tabs>
  );
}
