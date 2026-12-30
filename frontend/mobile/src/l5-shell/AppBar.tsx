// The top bar of the main tabs, after the web's phone top bar: the account avatar on the left
// opens the drawer, then the GatherX wordmark, and on Home and Explore the browse region at the right,
// which opens its picker (ADR 0027). The drawer also opens by a swipe from the left edge; the avatar is
// the way for TalkBack and for anyone whose system back gesture is on that edge.
import { useNavigation } from "expo-router";
import type { DrawerNavigationProp } from "expo-router/drawer";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import MapPin from "lucide-react-native/icons/map-pin";
import { createElement } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMe } from "../l4-features/auth/use-me";
import { useBrowseRegionSheet } from "../l4-features/discovery/BrowseRegionSheet";
import { useBrowseRegion } from "../l4-features/discovery/use-browse-region";
import { useAppTranslation } from "../lib/i18n";
import { useTheme } from "../l0-foundations";
import { AppText, Avatar, IconButton, PressableScale } from "../l1-controls";

export const APP_BAR_HEIGHT = 56;

/** The browse region of Home and Explore; pressing it opens the picker. */
function RegionButton() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const region = useBrowseRegion();
  const { show, sheet } = useBrowseRegionSheet();
  return (
    <>
      <PressableScale
        radius={24}
        accessibilityRole="button"
        accessibilityLabel={region ? t("app:region.current", { region: region.full }) : t("app:region.title")}
        onPress={show}
        containerStyle={{ maxWidth: "50%" }}
        style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm }}
      >
        {createElement(MapPin, { size: 16, strokeWidth: 1.75, color: colors.text })}
        <AppText variant="label" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ flexShrink: 1 }}>{region?.short ?? "…"}</AppText>
        {createElement(ChevronDown, { size: 16, strokeWidth: 1.75, color: colors.textMuted })}
      </PressableScale>
      {sheet}
    </>
  );
}

export function AppBar({ showRegion = false }: { showRegion?: boolean }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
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
      <View style={{ height: APP_BAR_HEIGHT, flexDirection: "row", alignItems: "center", gap: space.xs }}>
        <IconButton accessibilityLabel={t("nav:account")} onPress={() => navigation.openDrawer()}>
          <Avatar name={name} />
        </IconButton>
        <AppText variant="heading" maxFontSizeMultiplier={1.3} style={{ flex: 1 }}>GatherX</AppText>
        {showRegion && <RegionButton />}
      </View>
    </View>
  );
}
