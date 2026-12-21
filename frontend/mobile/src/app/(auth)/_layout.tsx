// The signed-out screens: sign in, create an account, forgot password. A signed-in user goes on to
// the app (the signed-in gate then asks for onboarding if the account has no username yet). They
// are full screen: the status bar is hidden here and on no other screen (owner, 2026-12-22).
import { Redirect, Stack } from "expo-router";
import { StatusBar } from "react-native";

import { useMe } from "../../l4-features/auth/use-me";
import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { headerOptions } from "../../l5-shell/navigation-theme";
import { Loading } from "../../l1-controls";

export default function AuthLayout() {
  const { t } = useAppTranslation();
  const theme = useTheme();
  const me = useMe();
  if (me.data) return <Redirect href="/explore" />;
  if (me.isPending) return <Loading fill label={t("common:checkingSession")} />;
  return (
    <>
      <StatusBar hidden />
      <Stack screenOptions={{ ...headerOptions(theme), headerShown: false }}>
        <Stack.Screen name="login" />
        <Stack.Screen name="signup" />
        <Stack.Screen name="forgot-password" options={{ headerShown: true, title: t("auth:link.forgotPassword") }} />
      </Stack>
    </>
  );
}
