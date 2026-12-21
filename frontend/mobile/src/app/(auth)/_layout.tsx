// The signed-out screens: sign in, create an account, forgot password. A signed-in user goes on to
// the app (the signed-in gate then asks for onboarding if the account has no username yet).
import { Redirect, Stack } from "expo-router";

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
    <Stack screenOptions={{ ...headerOptions(theme), headerShown: false }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="forgot-password" options={{ headerShown: true, title: t("auth:link.forgotPassword") }} />
    </Stack>
  );
}
