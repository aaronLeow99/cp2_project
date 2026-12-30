// The signed-in gate (A1.01): restores the session, applies the saved language and theme, and
// sends a signed-out user to the sign-in screen. An account without a username has not been
// onboarded yet (A1.02): only the onboarding screen is reachable until it saves, as on the web.
import { useQueryClient } from "@tanstack/react-query";
import { Redirect, router, Stack, usePathname } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { useMe } from "../../l4-features/auth/use-me";
import { ActivitySheet } from "../../l4-features/activity/ActivitySheet";
import { ConnectionBanner } from "../../l4-features/connection/ConnectionBanner";
import { waitingInvite } from "../../l4-features/invites/pending";
import { notificationKeys } from "../../l4-features/notifications/api";
import { OfferPopup } from "../../l4-features/notifications/OfferPopup";
import { PushOffer } from "../../l4-features/notifications/PushOffer";
import { usePush } from "../../l4-features/notifications/push-store";
import { useSettings } from "../../l4-features/settings/use-settings";
import { applyLocale, deviceLanguages, useAppTranslation } from "../../lib/i18n";
import { chooseLocale, themePreference } from "../../lib/preferences";
import { writePreferencesFile } from "../../lib/preferences-file";
import { usePreferences } from "../../lib/preferences-store";
import { useTheme } from "../../l0-foundations";
import { headerOptions } from "../../l5-shell/navigation-theme";
import { Button, Loading } from "../../l1-controls";
import { Notice, Screen } from "../../l2-compositions";

const SETTINGS = ["account", "appearance", "privacy", "language", "notifications"] as const;

export default function SignedInLayout() {
  const { t } = useAppTranslation();
  const theme = useTheme();
  const me = useMe();
  const signedIn = me.data != null;
  const { data: settings } = useSettings(signedIn);
  const savedLocale = settings?.locale;
  const savedTheme = settings?.theme;
  const setSaved = usePreferences((state) => state.setSaved);

  useEffect(() => {
    if (savedLocale === undefined) return;
    const saved = { locale: savedLocale, theme: themePreference(savedTheme) };
    setSaved(saved);
    writePreferencesFile(saved);
    void applyLocale(chooseLocale(savedLocale, deviceLanguages()));
  }, [savedLocale, savedTheme, setSaved]);

  // An invitation opened while signed out, or before onboarding, continues once the app opens.
  const onboarded = me.data != null && me.data.username !== null;
  const pathname = usePathname();
  const openInvite = useEffectEvent(() => {
    const slug = waitingInvite();
    if (slug && pathname !== `/activities/${slug}`) router.push({ pathname: "/activities/[id]", params: { id: slug } });
  });
  useEffect(() => {
    if (onboarded) openInvite();
  }, [onboarded]);

  // A pressed push says only that there is something to read: its page is read again and opened.
  const wanted = usePush((state) => state.wanted);
  const client = useQueryClient();
  const openNotifications = useEffectEvent(() => {
    usePush.setState({ wanted: false });
    void client.invalidateQueries({ queryKey: notificationKeys.all });
    if (pathname !== "/notifications") router.navigate("/notifications");
  });
  useEffect(() => {
    if (onboarded && wanted) openNotifications();
  }, [onboarded, wanted]);

  if (me.data === null) return <Redirect href="/login" />;
  if (me.data === undefined) {
    if (me.isError) {
      return (
        <Screen centered edges={["top", "left", "right", "bottom"]}>
          <Notice tone="error" message={t("errors:session.checkFailed")} />
          <Button variant="primary" label={t("common:retry")} disabled={me.isFetching} onPress={() => void me.refetch()} />
        </Screen>
      );
    }
    return <Loading fill label={t("common:checkingSession")} />;
  }
  return (
    <>
      {/* The pages end where the banner begins: a nested provider measures their own space. */}
      <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
        <SafeAreaProvider>
          <Stack screenOptions={headerOptions(theme)}>
            <Stack.Protected guard={onboarded}>
              <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
              <Stack.Screen name="activities/[id]" options={{ title: t("nav:activity"), headerShown: false }} />
              <Stack.Screen name="chat/[id]" options={{ title: t("nav:chat"), headerShown: false }} />
              <Stack.Screen name="manage/[id]" options={{ title: t("activity:manage.action") }} />
              <Stack.Screen name="edit/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="my-rsvps" options={{ title: t("activity:rsvp.mine") }} />
              <Stack.Screen name="settings/index" options={{ title: t("nav:settings") }} />
              {SETTINGS.map((section) => (
                <Stack.Screen key={section} name={`settings/${section}`} options={{ title: t(`settings:sections.${section}`) }} />
              ))}
              <Stack.Screen name="settings/account-information" options={{ title: t("settings:account.info") }} />
              <Stack.Screen name="settings/change-password" options={{ title: t("app:account.password") }} />
              <Stack.Screen name="settings/delete-account" options={{ title: t("settings:delete.title") }} />
              <Stack.Screen name="profile/index" options={{ title: t("nav:profile") }} />
              <Stack.Screen name="profile/edit" options={{ title: t("profile:edit.title") }} />
              <Stack.Screen name="u/[username]" options={{ title: t("nav:profile") }} />
              <Stack.Screen name="history" options={{ title: t("nav:history") }} />
              <Stack.Screen name="calendar" options={{ title: t("nav:calendar") }} />
            </Stack.Protected>
            <Stack.Protected guard={!onboarded}>
              <Stack.Screen name="onboarding" options={{ title: t("onboarding:title") }} />
            </Stack.Protected>
          </Stack>
        </SafeAreaProvider>
        <ConnectionBanner />
      </View>
      {onboarded && <ActivitySheet />}
      {onboarded && <OfferPopup />}
      {onboarded && <PushOffer />}
    </>
  );
}
