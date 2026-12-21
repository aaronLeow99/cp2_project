// The signed-in gate (A1.01): restores the session, applies the saved language and theme, and
// sends a signed-out user to the sign-in screen.
import { useQuery } from "@tanstack/react-query";
import { Redirect, Stack } from "expo-router";
import { useEffect } from "react";

import { useMe } from "../../features/auth/use-me";
import { fetchDisplaySettings } from "../../features/settings/api";
import { applyLocale, deviceLanguages, useAppTranslation } from "../../lib/i18n";
import { chooseLocale } from "../../lib/preferences";
import { usePreferences } from "../../lib/preferences-store";
import { settingsKey } from "../../lib/query";
import { useTheme } from "../../theme";
import { headerOptions } from "../../theme/navigation";
import { Button, Loading, Notice, Screen } from "../../ui";

export const unstable_settings = { initialRouteName: "(tabs)" };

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

  if (me.data === null) return <Redirect href="/" />;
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
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="activities/[id]" options={{ title: t("nav:activity") }} />
      <Stack.Screen name="my-rsvps" options={{ title: t("activity:rsvp.mine") }} />
    </Stack>
  );
}
