// The account drawer (LAYOUT, Android part): who is signed in, then Profile, History, Calendar and
// Settings, and Sign out at the bottom. Only Settings has content yet; the others open a "Coming
// soon" page until their tasks land.
import { router } from "expo-router";
import type { DrawerContentComponentProps } from "expo-router/drawer";
import LogOut from "lucide-react-native/icons/log-out";
import { createElement } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMe } from "../l4-features/auth/use-me";
import { useSignOut } from "../l4-features/auth/use-sign-out";
import { useAppTranslation } from "../lib/i18n";
import { useTheme } from "../l0-foundations";
import { CalendarIcon, HistoryIcon, SettingsIcon, UserIcon, type DuotoneIcon } from "../l0-foundations/coolicons";
import { AppText, Avatar, PressableScale } from "../l1-controls";
import { Notice } from "../l2-compositions";

type Icon = DuotoneIcon | typeof LogOut;

function DrawerRow({ icon, label, onPress, disabled = false }: { icon: Icon; label: string; onPress: () => void; disabled?: boolean }) {
  const { colors, radius, space } = useTheme();
  return (
    <PressableScale
      radius={radius.md}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      containerStyle={{ opacity: disabled ? 0.38 : 1 }}
      style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.lg, paddingHorizontal: space.lg }}
    >
      {createElement(icon, { size: 24, color: colors.text })}
      <AppText style={{ flexShrink: 1 }}>{label}</AppText>
    </PressableScale>
  );
}

export function DrawerContent({ navigation }: DrawerContentComponentProps) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useMe().data;
  const signOut = useSignOut();
  const go = (href: Parameters<typeof router.push>[0]) => {
    navigation.closeDrawer();
    router.push(href);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View style={{ padding: space.lg, gap: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Avatar name={profile?.display_name ?? ""} size={56} />
        <AppText variant="heading" numberOfLines={1}>{profile?.display_name}</AppText>
        <AppText variant="muted" numberOfLines={1}>{profile?.username ? `@${profile.username}` : ""}</AppText>
      </View>
      <ScrollView contentContainerStyle={{ padding: space.sm, gap: space.xs }}>
        <DrawerRow icon={UserIcon} label={t("nav:profile")} onPress={() => go("/profile")} />
        <DrawerRow icon={HistoryIcon} label={t("nav:history")} onPress={() => go("/history")} />
        <DrawerRow icon={CalendarIcon} label={t("nav:calendar")} onPress={() => go("/calendar")} />
        <DrawerRow icon={SettingsIcon} label={t("nav:settings")} onPress={() => go("/settings")} />
      </ScrollView>
      <View style={{ padding: space.sm, gap: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
        {signOut.isError && <Notice tone="error" message={t("errors:auth.localSignOutFailed")} />}
        <DrawerRow
          icon={LogOut}
          label={t(signOut.isPending ? "common:pleaseWait" : "auth:action.signOut")}
          disabled={signOut.isPending}
          onPress={() => signOut.mutate()}
        />
      </View>
    </View>
  );
}
