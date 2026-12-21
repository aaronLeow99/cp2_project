// A page whose feature arrives in a later task: its name and "Coming soon".
import { useAppTranslation } from "../lib/i18n";
import { AppText } from "../l1-controls";
import { Screen } from "../l2-compositions";

export function ComingSoon({ title }: { title: string }) {
  const { t } = useAppTranslation();
  return (
    <Screen>
      <AppText variant="title">{title}</AppText>
      <AppText variant="muted">{t("common:comingSoon")}</AppText>
    </Screen>
  );
}
