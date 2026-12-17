import {
  Bell,
  CalendarCheck,
  CalendarDays,
  Compass,
  History,
  House,
  LogOut,
  MessageCircle,
  Plus,
  Settings,
  User,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet, useMatch, useNavigate } from "react-router";
import { Avatar } from "../../components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRowItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { GlassSurface } from "../../components/ui/glass";
import { ListGroup, ListRow } from "../../components/ui/list-group";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "../../components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip";
import { useCategorySelectionSync } from "../../features/activities/hooks/useCategorySelection";
import { useSession, useSignOut } from "../../features/auth/api";
import { VerifyEmailBanner } from "../../features/auth/components/VerifyEmailBanner";
import { useApplySettings } from "../../features/settings/api";
import { BRAND_NAME } from "../../lib/brand";
import { cn } from "../../lib/cn";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";

/**
 * Signed-in layout (web_architecture section 8, layout sample "Sidebar"). Floating glass
 * navigation: below 768 px a top bar (account drawer) and a five-item bottom bar; from 768 px an
 * 80 px icon rail; from 1280 px a 264 px sidebar with labels, Create and the account card.
 * Content max 1200 px.
 */

type NavKey =
  "forYou" | "explore" | "notifications" | "chat" | "history" | "calendar" | "profile" | "settings";

/** `prefix`: also current on the pages below it (`/settings/appearance`). */
type NavItem = { key: NavKey; icon: LucideIcon; to?: string; prefix?: boolean };

/** Sidebar and rail order; an item without `to` has no page yet and shows "Coming soon". */
const NAV: NavItem[] = [
  { key: "forYou", icon: House, to: "/" },
  { key: "explore", icon: Compass, to: "/explore" },
  { key: "notifications", icon: Bell },
  { key: "chat", icon: MessageCircle },
  { key: "history", icon: History },
  { key: "calendar", icon: CalendarDays },
  { key: "profile", icon: User },
  { key: "settings", icon: Settings, to: "/settings", prefix: true },
];

const byKey = (key: NavKey) => NAV.find((item) => item.key === key) as NavItem;
/** Phone bottom bar: For You, Explore, Create (in the middle), Chat, Notifications. */
const BAR_START = [byKey("forYou"), byKey("explore")];
const BAR_END = [byKey("chat"), byKey("notifications")];
/** Phone account drawer: the destinations the bottom bar leaves out. */
const DRAWER = [byKey("profile"), byKey("history"), byKey("calendar"), byKey("settings")];

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
// Rail: icon only, label in a tooltip. Sidebar: icon and label in a pill row.
const SIDE_ITEM = cn(
  "pressable flex min-h-12 items-center justify-center gap-3 rounded-full p-3 text-text xl:justify-start xl:px-4 xl:text-lg [&_svg]:size-6 [&_svg]:shrink-0",
  FOCUS,
);
const BAR_ITEM = cn(
  "pressable flex min-h-12 flex-1 items-center justify-center rounded-full text-text [&_svg]:size-6 [&_svg]:shrink-0",
  FOCUS,
);
const SIDE_LABEL = "sr-only xl:not-sr-only";

/** One destination: a link when its page exists, otherwise a focusable "Coming soon" button. */
function Destination({ item, place }: { item: NavItem; place: "side" | "bar" }) {
  const { t } = useAppTranslation();
  const [hint, setHint] = useState(false);
  // The tooltip trigger (Radix Slot) turns function props into strings, so NavLink gets plain
  // className and children; the active state comes from the router here instead.
  const path = item.prefix ? `${item.to}/*` : (item.to ?? "");
  const active = useMatch({ path, end: true }) !== null && item.to !== undefined;
  const label = t(`nav:${item.key}`);
  const Icon = item.icon;
  const side = place === "side";
  if (item.to) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <NavLink
            to={item.to}
            end={!item.prefix}
            className={cn(
              side ? SIDE_ITEM : BAR_ITEM,
              "hover:bg-glass-fill",
              active && "bg-glass-fill font-semibold",
            )}
          >
            <Icon aria-hidden="true" strokeWidth={active ? 2.4 : 1.8} />
            <span className={side ? SIDE_LABEL : "sr-only"}>{label}</span>
          </NavLink>
        </TooltipTrigger>
        {/* Only the rail hides a visible label, so only the rail shows it as a tooltip. */}
        {side && (
          <TooltipContent side="right" className="hidden md:block xl:hidden">
            {label}
          </TooltipContent>
        )}
      </Tooltip>
    );
  }
  // No page yet: focusable so keyboard and touch users can read why it does nothing.
  return (
    <Tooltip open={hint} onOpenChange={setHint}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-disabled="true"
          className={cn(side ? SIDE_ITEM : BAR_ITEM, "cursor-not-allowed text-text-muted")}
          onClick={() => setHint(true)}
        >
          <Icon aria-hidden="true" strokeWidth={1.8} />
          <span className={side ? SIDE_LABEL : "sr-only"}>{label}</span>{" "}
          <span className="sr-only">{t("common:comingSoon")}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side={side ? "right" : "top"} className="flex flex-col">
        <span className={side ? "xl:hidden" : undefined}>{label}</span>
        <span>{t("common:comingSoon")}</span>
      </TooltipContent>
    </Tooltip>
  );
}

function CreateButton({ place }: { place: "side" | "bar" }) {
  const { t } = useAppTranslation();
  return (
    <NavLink
      to="/create"
      aria-label={t("nav:create")}
      className={cn(
        "pressable flex shrink-0 items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-fg hover:bg-primary-hover",
        FOCUS,
        place === "side" ? "mt-4 size-12 self-center xl:h-12 xl:w-full" : "size-11",
      )}
    >
      <Plus aria-hidden="true" strokeWidth={2.4} />
      <span className={place === "side" ? SIDE_LABEL : "sr-only"}>{t("nav:create")}</span>
    </NavLink>
  );
}

/** Profile (no page yet) and Sign out, under the account card or the rail avatar. */
function AccountMenu({ name, email, onSignOut, signingOut }: AccountProps) {
  const { t } = useAppTranslation();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "group pressable flex items-center justify-center gap-3 rounded-full p-1 text-left hover:bg-glass-fill data-[state=open]:bg-glass-fill xl:justify-start xl:p-2",
          FOCUS,
        )}
      >
        <Avatar name={name} />
        {/* The button's name is the person: hidden visually in the rail, shown in the sidebar. */}
        <span className="sr-only flex-col xl:not-sr-only xl:flex xl:min-w-0">
          <span className="truncate text-sm font-semibold">{name}</span>{" "}
          {/* Muted text on a fill is under 4.5:1, so the email turns full strength when filled. */}
          <span className="truncate text-xs text-text-muted group-hover:text-text group-active:text-text group-data-[state=open]:text-text">
            {email}
          </span>
        </span>
      </DropdownMenuTrigger>
      {/* The menu is the glass list group (glass-list reference): full-width rows. */}
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-72 overflow-hidden rounded-2xl p-0"
      >
        <DropdownMenuLabel className="flex flex-col px-4 py-3">
          <span className="truncate text-text">{name}</span>
          <span className="truncate font-normal">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <ListRow
          asChild
          icon={User}
          label={t("nav:profile")}
          value={t("common:comingSoon")}
          chevron
        >
          <DropdownMenuRowItem disabled />
        </ListRow>
        <ListRow asChild icon={CalendarCheck} label={t("activity:manage.hosted")} chevron>
          <DropdownMenuRowItem onSelect={() => void navigate("/hosted")} />
        </ListRow>
        <ListRow
          asChild
          icon={LogOut}
          label={t("auth:action.signOut")}
          value={signingOut ? t("common:pleaseWait") : undefined}
        >
          <DropdownMenuRowItem disabled={signingOut} onSelect={onSignOut} />
        </ListRow>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type AccountProps = {
  name: string;
  email: string;
  onSignOut: () => void;
  signingOut: boolean;
};

/** Phone account drawer from the top-left avatar (X style). */
function AccountDrawer({ name, email, onSignOut, signingOut }: AccountProps) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger className={cn("pressable rounded-full p-1 hover:bg-glass-fill", FOCUS)}>
        <Avatar name={name} size="sm" />
        {/* Text, not aria-label: the visible initials must not contradict the name. */}
        <span className="sr-only">{t("nav:account")}</span>
      </SheetTrigger>
      <SheetContent side="left" closeLabel={t("common:close")} className="gap-6">
        <div className="flex flex-col gap-3 pr-10">
          <Avatar name={name} size="lg" />
          <div className="flex min-w-0 flex-col">
            <SheetTitle className="truncate text-lg">{name}</SheetTitle>
            <SheetDescription className="truncate">{email}</SheetDescription>
          </div>
        </div>
        {/* Links close the drawer; destinations without a page yet still read "Coming soon". */}
        <ListGroup>
          <ListRow asChild icon={CalendarCheck} label={t("activity:manage.hosted")} chevron>
            <Link to="/hosted" onClick={() => setOpen(false)} />
          </ListRow>
          {DRAWER.map((item) =>
            item.to ? (
              <ListRow key={item.key} asChild icon={item.icon} label={t(`nav:${item.key}`)} chevron>
                <Link to={item.to} onClick={() => setOpen(false)} />
              </ListRow>
            ) : (
              <ListRow
                key={item.key}
                icon={item.icon}
                label={t(`nav:${item.key}`)}
                value={t("common:comingSoon")}
                chevron
                disabled
              />
            ),
          )}
        </ListGroup>
        <ListGroup className="mt-auto">
          <ListRow
            icon={LogOut}
            label={t("auth:action.signOut")}
            value={signingOut ? t("common:pleaseWait") : undefined}
            disabled={signingOut}
            aria-busy={signingOut || undefined}
            onClick={onSignOut}
          />
        </ListGroup>
      </SheetContent>
    </Sheet>
  );
}

/** The text wordmark (D-14), visible in every layout: 14 px in the 80 px rail, 20 px in the
 * sidebar, 18 px in the phone top bar. Never translated (`lib/brand.ts`). */
function Logo({ place }: { place: "panel" | "bar" }) {
  return (
    <NavLink
      to="/"
      className={cn(
        "rounded-full font-display font-bold tracking-tight whitespace-nowrap",
        place === "panel" ? "text-sm xl:text-xl" : "text-lg",
        FOCUS,
      )}
    >
      {BRAND_NAME}
    </NavLink>
  );
}

export function AppShell() {
  useCategorySelectionSync();
  const { t } = useAppTranslation();
  const session = useSession();
  const signOut = useSignOut();
  // The saved theme and language, on every signed-in page (T-W1.07).
  useApplySettings();
  const email = session.data?.email ?? "";
  const account: AccountProps = {
    // Usernames arrive in T-W1.06; until then the card shows the email.
    name: session.data?.display_name || email,
    email,
    onSignOut: () => signOut.mutate(),
    signingOut: signOut.isPending,
  };

  return (
    <TooltipProvider>
      <div className="min-h-dvh bg-bg pt-[calc(3.5rem+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] text-text md:pt-0 md:pb-0 md:pl-26 xl:pl-72">
        <a
          href="#main"
          className="sr-only z-50 rounded-full bg-surface px-4 py-2 text-text focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {t("nav:skipToContent")}
        </a>

        {/* Phone: top bar with the account drawer and the wordmark. */}
        <GlassSurface asChild elevation="control">
          <header className="fixed inset-x-0 top-0 z-40 grid grid-cols-3 items-center px-3 pt-[env(safe-area-inset-top)] md:hidden">
            <div className="flex h-14 items-center">
              <AccountDrawer {...account} />
            </div>
            <div className="flex justify-center">
              <Logo place="bar" />
            </div>
          </header>
        </GlassSurface>

        {/* Phone: floating bottom bar, clear of the home indicator. */}
        <GlassSurface asChild>
          <nav
            aria-label={t("nav:main")}
            className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 rounded-full p-1 md:hidden"
          >
            <ul className="flex items-center gap-1">
              {BAR_START.map((item) => (
                <li key={item.key} className="flex flex-1">
                  <Destination item={item} place="bar" />
                </li>
              ))}
              <li className="flex flex-1 justify-center">
                <CreateButton place="bar" />
              </li>
              {BAR_END.map((item) => (
                <li key={item.key} className="flex flex-1">
                  <Destination item={item} place="bar" />
                </li>
              ))}
            </ul>
          </nav>
        </GlassSurface>

        {/* Tablet rail and desktop sidebar: one floating glass panel. */}
        <GlassSurface className="fixed top-3 bottom-3 left-3 z-40 hidden w-20 flex-col gap-1 overflow-y-auto rounded-2xl p-3 md:flex xl:w-66 xl:p-4">
          <div className="flex justify-center pt-1 pb-4 xl:justify-start xl:px-2">
            <Logo place="panel" />
          </div>
          <nav aria-label={t("nav:main")}>
            <ul className="flex flex-col gap-1">
              {NAV.map((item) => (
                <li key={item.key} className="flex flex-col">
                  <Destination item={item} place="side" />
                </li>
              ))}
            </ul>
          </nav>
          <CreateButton place="side" />
          <div className="mt-auto flex flex-col pt-4">
            <AccountMenu {...account} />
          </div>
        </GlassSurface>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-300 p-6 focus:outline-none">
          {signOut.isError && (
            <p role="alert" className="mb-4 text-danger">
              {t(errorKey(signOut.error, "errors:auth.signOutFailed"))}
            </p>
          )}
          {session.data?.email_verified === false && <VerifyEmailBanner email={email} />}
          <Outlet />
        </main>
      </div>
    </TooltipProvider>
  );
}
