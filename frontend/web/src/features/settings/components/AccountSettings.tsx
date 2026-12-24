import { PencilLine } from "lucide-react";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import { useAppTranslation } from "../../../lib/i18n";
import { useSession } from "../../auth/api";
import { SettingsSection } from "./SettingsSection";

/**
 * Settings › Account (ui-spec 8.2, D-39): account information only; region browsing lives in the
 * top-right header (ADR 0027) and avatar/banner editing lives in Edit profile on the profile page.
 * Unfinished actions (change password, delete account) stay hidden until built (ui-spec 8.3).
 */
export function AccountSettings() {
  const { t } = useAppTranslation();
  const session = useSession().data;
  const username = session?.username;
  return (
    <SettingsSection title={t("settings:sections.account")} intro={t("settings:account.intro")}>
      <div className="flex flex-col gap-4 rounded-md border border-border p-4">
        <h3 className="text-label font-semibold">{t("settings:account.info")}</h3>
        <dl className="grid gap-3">
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <dt className="text-label text-text-muted">{t("settings:account.displayName")}</dt>
            <dd className="min-w-0 break-words text-body">
              {session?.display_name || t("settings:account.none")}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <dt className="text-label text-text-muted">{t("settings:account.username")}</dt>
            <dd className="min-w-0 break-words text-body">
              {username ? `@${username}` : t("settings:account.none")}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <dt className="text-label text-text-muted">{t("settings:account.email")}</dt>
            <dd className="flex min-w-0 flex-wrap items-center gap-2 text-body">
              <span className="break-all">{session?.email || t("settings:account.none")}</span>
              {session && (
                <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-small text-text-muted">
                  {t(
                    session.email_verified
                      ? "settings:account.verified"
                      : "settings:account.unverified",
                  )}
                </span>
              )}
            </dd>
          </div>
        </dl>
        {username && (
          <div className="flex flex-col items-start gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-body text-text-muted">{t("settings:account.profileHint")}</p>
            <Button asChild variant="outline" size="sm">
              <Link to={`/u/${encodeURIComponent(username)}?edit=1`}>
                <PencilLine aria-hidden="true" />
                {t("settings:account.editProfile")}
              </Link>
            </Button>
          </div>
        )}
      </div>
    </SettingsSection>
  );
}
