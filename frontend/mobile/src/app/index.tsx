// The app's entry: a signed-in user goes to Explore, anyone else to the sign-in screen.
import { Redirect } from "expo-router";

import { useMe } from "../l4-features/auth/use-me";
import { useAppTranslation } from "../lib/i18n";
import { Loading } from "../l1-controls";

export default function Index() {
  const { t } = useAppTranslation();
  const me = useMe();
  if (me.isPending) return <Loading fill label={t("common:checkingSession")} />;
  return <Redirect href={me.data ? "/explore" : "/login"} />;
}
