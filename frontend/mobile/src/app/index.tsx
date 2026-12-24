// The app's entry: a signed-out user goes to the sign-in screen, anyone else to Home. When the session
// could not be checked, such as with no connection, the signed-in gate says so and offers Retry.
import { Redirect } from "expo-router";

import { useMe } from "../l4-features/auth/use-me";
import { useAppTranslation } from "../lib/i18n";
import { Loading } from "../l1-controls";

export default function Index() {
  const { t } = useAppTranslation();
  const me = useMe();
  if (me.isPending) return <Loading fill label={t("common:checkingSession")} />;
  return <Redirect href={me.data === null ? "/login" : "/home"} />;
}
