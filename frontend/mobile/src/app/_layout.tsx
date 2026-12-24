// Root of the app (A1.01): fonts, the one query client, the theme and the language. Importing
// lib/i18n also initialises the translations before the first screen renders.
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { StatusBar, View } from "react-native";

import { useAppTranslation } from "../lib/i18n";
import { createQueryClient, followAppState } from "../lib/query";
import { useTheme } from "../l0-foundations";
import { useAppFonts } from "../l0-foundations/fonts";
import { Toaster } from "../l2-compositions";
import { headerOptions } from "../l5-shell/navigation-theme";

export default function RootLayout() {
  const [client] = useState(createQueryClient);
  const fontsReady = useAppFonts();
  const theme = useTheme();
  const { t } = useAppTranslation();

  useEffect(() => followAppState(), []);

  if (!fontsReady) return <View style={{ flex: 1, backgroundColor: theme.colors.bg }} />;
  return (
    <QueryClientProvider client={client}>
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
