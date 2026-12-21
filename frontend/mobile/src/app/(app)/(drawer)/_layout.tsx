// The app shell (owner requirement, 2026-12-22): the account drawer, opened by a swipe from the
// left edge or the avatar in the top bar, around the five main tabs. The first 24 dp of the edge
// belong to the system back gesture; the swipe zone is 64 dp wide so the part beyond them is ours,
// and the avatar is the way in for anyone who cannot swipe.
import Drawer from "expo-router/drawer";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { useTheme } from "../../../l0-foundations";
import { DrawerContent } from "../../../l5-shell/DrawerContent";

export default function DrawerLayout() {
  const { colors } = useTheme();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Drawer
        drawerContent={(props) => <DrawerContent {...props} />}
        screenOptions={{
          headerShown: false,
          drawerType: "front",
          swipeEdgeWidth: 64,
          drawerStyle: { width: 304, backgroundColor: colors.surface },
          overlayColor: "rgba(0,0,0,0.45)",
        }}
      >
        <Drawer.Screen name="(tabs)" />
      </Drawer>
    </GestureHandlerRootView>
  );
}
