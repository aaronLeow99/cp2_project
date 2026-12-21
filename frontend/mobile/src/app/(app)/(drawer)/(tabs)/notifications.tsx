// The notifications tab: a placeholder until its task lands (owner, 2026-12-22).
import { useAppTranslation } from "../../../../lib/i18n";
import { ComingSoon } from "../../../../l5-shell/ComingSoon";

export default function NotificationsScreen() {
  const { t } = useAppTranslation();
  return <ComingSoon title={t("nav:notifications")} />;
}
