// Root of the app (A1.01): fonts, the one query client, the theme and the language. Importing
// lib/i18n also initialises the translations before the first screen renders.
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { Appearance, StatusBar, View } from "react-native";

import { clearSignedInState } from "../l4-features/auth/clear-signed-in";
import { onSessionLost } from "../l4-features/auth/session";
import { watchConnection } from "../l4-features/connection/watch";
import { PushKeeper } from "../l4-features/notifications/PushKeeper";
import { applyLocale, deviceLanguages, useAppTranslation } from "../lib/i18n";
import { deleteAllPicked } from "../lib/picked-files";
import { chooseLocale } from "../lib/preferences";
import { readPreferencesFile } from "../lib/preferences-file";
import { usePreferences } from "../lib/preferences-store";
import { createQueryClient, followAppState } from "../lib/query";
import { useTheme } from "../l0-foundations";
import { useAppFonts } from "../l0-foundations/fonts";
import { Toaster } from "../l2-compositions";
import { headerOptions } from "../l5-shell/navigation-theme";

// The theme and language of the last session, before the first screen draws.
const saved = readPreferencesFile();
if (saved) {
  usePreferences.getState().setSaved(saved);
  void applyLocale(chooseLocale(saved.locale, deviceLanguages()));
}

deleteAllPicked();

export default function RootLayout() {
  const [client] = useState(createQueryClient);
  const fontsReady = useAppFonts();
  const theme = useTheme();
  const { t } = useAppTranslation();

  useEffect(() => followAppState(), []);
  useEffect(() => watchConnection(client), [client]);
  useEffect(() => onSessionLost(() => clearSignedInState(client, "login lost")), [client]);

  // Android's own parts (navigation bar buttons, keyboard, text menus) follow the chosen theme too.
  const preference = usePreferences((state) => state.theme);
  useEffect(() => Appearance.setColorScheme(preference === "system" ? "unspecified" : preference), [preference]);

  if (!fontsReady) return <View style={{ flex: 1, backgroundColor: theme.colors.bg }} />;
  return (
    <QueryClientProvider client={client}>
      <PushKeeper />
      <StatusBar barStyle={theme.scheme === "dark" ? "light-content" : "dark-content"} />
      <Stack screenOptions={{ ...headerOptions(theme), headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="status" options={{ headerShown: true, title: t("common:systemStatus") }} />
      </Stack>
      <Toaster closeLabel={t("common:close")} />
    </QueryClientProvider>
  );
}
