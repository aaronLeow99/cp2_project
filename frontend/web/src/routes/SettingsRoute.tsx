import { Bell, ChevronLeft, Palette, Languages, Shield, User, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { Link, Navigate, NavLink, useParams } from "react-router";
import { ListGroup, ListRow } from "../components/ui/list-group";
import { cn } from "../lib/cn";
import { useAppTranslation } from "../lib/i18n";
import { AccountInformation } from "../features/settings/components/AccountInformation";
import { AccountSettings } from "../features/settings/components/AccountSettings";
import { AppearanceSettings } from "../features/settings/components/AppearanceSettings";
import { ChangePassword } from "../features/settings/components/ChangePassword";
import { DeleteAccount } from "../features/settings/components/DeleteAccount";
import { LanguageSettings } from "../features/settings/components/LanguageSettings";
import { NotificationSettings } from "../features/settings/components/NotificationSettings";
import { PrivacySettings } from "../features/settings/components/PrivacySettings";

type SectionKey = "account" | "appearance" | "privacy" | "language" | "notifications";

/** Only the sections built so far; later tasks add theirs (owner, T-W1.07). */
const SECTIONS: { key: SectionKey; icon: LucideIcon; Component: () => React.JSX.Element }[] = [
  { key: "account", icon: User, Component: AccountSettings },
  { key: "appearance", icon: Palette, Component: AppearanceSettings },
  { key: "privacy", icon: Shield, Component: PrivacySettings },
  { key: "language", icon: Languages, Component: LanguageSettings },
  { key: "notifications", icon: Bell, Component: NotificationSettings },
];

/** The pages that the rows of Account open: `/settings/account/<key>`. */
const ACCOUNT_PAGES = [
  { key: "information", Component: AccountInformation },
  { key: "password", Component: ChangePassword },
  { key: "delete", Component: DeleteAccount },
];

const BACK =
  "-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-full pr-3 pl-2 text-label font-semibold hover:bg-glass-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** From 768 px the section nav sits beside the content (LAYOUT.md "Settings"). */
const WIDE = "(min-width: 768px)";

/**
 * `/settings/:section` (T-W1.07, a page in the shell; refined-mono layout). Phone: `/settings` is
 * the list of sections and each section is its own screen with a way back. From 768 px the nav
 * stays beside the section, and `/settings` opens Account. A row of Account opens its own page
 * (`/settings/account/:item`), with a way back at every width.
 */
export function SettingsRoute() {
  const { t } = useAppTranslation();
  const { section, item } = useParams();
  const navId = useId();
  const current = SECTIONS.find(({ key }) => key === section);
  const inner =
    current?.key === "account" ? ACCOUNT_PAGES.find(({ key }) => key === item) : undefined;
  if (section && !current) return <Navigate replace to="/settings" />;
  if (current && item && !inner) return <Navigate replace to={`/settings/${current.key}`} />;
  if (!current && window.matchMedia(WIDE).matches) {
    return <Navigate replace to="/settings/account" />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className={cn("flex flex-col gap-1", current && "max-md:sr-only")}>
        <h1 className="text-h1">{t("settings:title")}</h1>
        <p className="text-body text-text-muted">{t("settings:intro")}</p>
      </div>
      <div className="flex flex-col gap-6 md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:items-start xl:grid-cols-[15rem_minmax(0,47.5rem)]">
        <nav
          aria-labelledby={navId}
          className={cn("md:sticky md:top-6", current && "max-md:hidden")}
        >
          <h2 id={navId} className="sr-only">
            {t("settings:sections.label")}
          </h2>
          <ListGroup>
            {SECTIONS.map(({ key, icon }) => (
              <ListRow
                key={key}
                asChild
                icon={icon}
                label={t(`settings:sections.${key}`)}
                chevron
                className="aria-[current=page]:bg-glass-fill-selected aria-[current=page]:font-semibold"
              >
                <NavLink to={`/settings/${key}`} />
              </ListRow>
            ))}
          </ListGroup>
        </nav>
        {current && (
          <div className="flex min-w-0 flex-col gap-4">
            <Link
              to={inner ? "/settings/account" : "/settings"}
              className={cn(BACK, !inner && "md:hidden")}
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
              {t(inner ? "settings:account.back" : "settings:back")}
            </Link>
            {inner ? <inner.Component /> : <current.Component />}
          </div>
        )}
      </div>
    </div>
  );
}
