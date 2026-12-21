// The account drawer, after the web's phone drawer: who is signed in, then Hosted activities,
// Profile, History, Calendar and Settings, and Sign out at the bottom. Only Settings and My RSVPs
// have content yet; the others open a "Coming soon" page until their tasks land.
import { router } from "expo-router";
import type { DrawerContentComponentProps } from "expo-router/drawer";
import CalendarCheck from "lucide-react-native/icons/calendar-check";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import History from "lucide-react-native/icons/history";
import LogOut from "lucide-react-native/icons/log-out";
import Settings from "lucide-react-native/icons/settings";
import Ticket from "lucide-react-native/icons/ticket";
import User from "lucide-react-native/icons/user";
import { createElement } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMe } from "../l4-features/auth/use-me";
import { useSignOut } from "../l4-features/auth/use-sign-out";
import { useAppTranslation } from "../lib/i18n";
import { useTheme } from "../l0-foundations";
import { AppText, Avatar } from "../l1-controls";
import { Notice } from "../l2-compositions";

type Icon = typeof User;

function DrawerRow({ icon, label, onPress, disabled = false }: { icon: Icon; label: string; onPress: () => void; disabled?: boolean }) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        gap: space.lg,
        paddingHorizontal: space.lg,
        borderRadius: radius.md,
        backgroundColor: pressed ? colors.primarySoft : "transparent",
        opacity: disabled ? 0.55 : 1,
      })}
    >
      {createElement(icon, { size: 22, color: colors.text })}
      <AppText style={{ flexShrink: 1 }}>{label}</AppText>
    </Pressable>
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
        <AppText variant="muted" numberOfLines={1}>{profile?.email}</AppText>
      </View>
      <ScrollView contentContainerStyle={{ padding: space.sm, gap: space.xs }}>
        <DrawerRow icon={CalendarCheck} label={t("nav:hosted")} onPress={() => go("/hosted")} />
        <DrawerRow icon={User} label={t("nav:profile")} onPress={() => go("/profile")} />
        <DrawerRow icon={History} label={t("nav:history")} onPress={() => go("/history")} />
        <DrawerRow icon={CalendarDays} label={t("nav:calendar")} onPress={() => go("/calendar")} />
        <DrawerRow icon={Ticket} label={t("activity:rsvp.mine")} onPress={() => go("/my-rsvps")} />
        <DrawerRow icon={Settings} label={t("nav:settings")} onPress={() => go("/settings")} />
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
