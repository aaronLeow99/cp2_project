// The signed-in gate (A1.01): restores the session, applies the saved language and theme, and
// sends a signed-out user to the sign-in screen. An account without a username has not been
// onboarded yet (A1.02): only the onboarding screen is reachable until it saves, as on the web.
import { useQuery } from "@tanstack/react-query";
import { Redirect, router, Stack, usePathname } from "expo-router";
import { useEffect, useEffectEvent } from "react";

import { useMe } from "../../l4-features/auth/use-me";
import { waitingInvite } from "../../l4-features/invites/pending";
import { fetchDisplaySettings } from "../../l4-features/settings/api";
import { applyLocale, deviceLanguages, useAppTranslation } from "../../lib/i18n";
import { chooseLocale } from "../../lib/preferences";
import { usePreferences } from "../../lib/preferences-store";
import { settingsKey } from "../../lib/query";
import { useTheme } from "../../l0-foundations";
import { headerOptions } from "../../l5-shell/navigation-theme";
import { Button, Loading } from "../../l1-controls";
import { Notice, Screen } from "../../l2-compositions";


export default function SignedInLayout() {
  const { t } = useAppTranslation();
  const theme = useTheme();
  const me = useMe();
  const signedIn = me.data != null;
  const settings = useQuery({ queryKey: settingsKey, queryFn: ({ signal }) => fetchDisplaySettings(signal), enabled: signedIn });
  const setSaved = usePreferences((state) => state.setSaved);

  useEffect(() => {
    if (!settings.data) return;
    setSaved(settings.data);
    void applyLocale(chooseLocale(settings.data.locale, deviceLanguages()));
  }, [settings.data, setSaved]);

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
    <Stack screenOptions={headerOptions(theme)}>
      <Stack.Protected guard={onboarded}>
        <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
        <Stack.Screen name="activities/[id]" options={{ title: t("nav:activity"), headerShown: false }} />
        <Stack.Screen name="chat/[id]" options={{ title: t("nav:chat"), headerShown: false }} />
        <Stack.Screen name="manage/[id]" options={{ title: t("activity:manage.action") }} />
        <Stack.Screen name="edit/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="my-rsvps" options={{ title: t("activity:rsvp.mine") }} />
        <Stack.Screen name="settings" options={{ title: t("nav:settings") }} />
        <Stack.Screen name="profile" options={{ title: t("nav:profile") }} />
        <Stack.Screen name="history" options={{ title: t("nav:history") }} />
        <Stack.Screen name="calendar" options={{ title: t("nav:calendar") }} />
      </Stack.Protected>
      <Stack.Protected guard={!onboarded}>
        <Stack.Screen name="onboarding" options={{ title: t("onboarding:title") }} />
      </Stack.Protected>
    </Stack>
  );
}
