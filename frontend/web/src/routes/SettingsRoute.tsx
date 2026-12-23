import { Bell, ChevronLeft, Palette, Languages, Shield, User, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { Link, Navigate, NavLink, useParams } from "react-router";
import { ListGroup, ListRow } from "../components/ui/list-group";
import { cn } from "../lib/cn";
import { useAppTranslation } from "../lib/i18n";
import { AccountSettings } from "../features/settings/components/AccountSettings";
import { AppearanceSettings } from "../features/settings/components/AppearanceSettings";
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

/** From 768 px the section nav sits beside the content (LAYOUT.md "Settings"). */
const WIDE = "(min-width: 768px)";

/**
 * `/settings/:section` (T-W1.07, a page in the shell; refined-mono layout). Phone: `/settings` is
 * the list of sections and each section is its own screen with a way back. From 768 px the nav
 * stays beside the section, and `/settings` opens Account.
 */
export function SettingsRoute() {
  const { t } = useAppTranslation();
  const { section } = useParams();
  const navId = useId();
  const current = SECTIONS.find((item) => item.key === section);
  if (section && !current) return <Navigate replace to="/settings" />;
  if (!current && window.matchMedia(WIDE).matches) {
    return <Navigate replace to="/settings/account" />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className={cn("flex flex-col gap-1", current && "max-md:sr-only")}>
        <h1 className="font-display text-2xl font-bold tracking-tight">{t("settings:title")}</h1>
        <p className="text-sm text-text-muted">{t("settings:intro")}</p>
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
              to="/settings"
              className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-full pr-3 pl-2 text-sm font-semibold hover:bg-glass-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:hidden"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
              {t("settings:back")}
            </Link>
            <current.Component />
          </div>
        )}
      </div>
    </div>
  );
}
