import { IdCard, KeyRound, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { ListGroup, ListRow } from "../../../components/ui/list-group";
import { useAppTranslation } from "../../../lib/i18n";
import { SettingsSection } from "./SettingsSection";

/**
 * Settings › Account (ui-spec 11, D-39): one row per page. The browse region is in the header
 * (ADR 0027), and the name, bio and images are in Edit profile.
 */
export function AccountSettings() {
  const { t } = useAppTranslation();
  return (
    <SettingsSection title={t("settings:sections.account")} intro={t("settings:account.intro")}>
      <ListGroup>
        <ListRow
          asChild
          icon={IdCard}
          label={t("settings:account.info")}
          description={t("settings:account.infoHint")}
          chevron
        >
          <Link to="/settings/account/information" />
        </ListRow>
        <ListRow
          asChild
          icon={KeyRound}
          label={t("settings:password.title")}
          description={t("settings:password.hint")}
          chevron
        >
          <Link to="/settings/account/password" />
        </ListRow>
        <ListRow
          asChild
          icon={Trash2}
          label={t("settings:delete.title")}
          description={t("settings:delete.hint")}
          chevron
        >
          <Link to="/settings/account/delete" />
        </ListRow>
      </ListGroup>
    </SettingsSection>
  );
}
