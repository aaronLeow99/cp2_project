import { CalendarCheck, LogOut } from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Link,
  matchPath,
  NavLink,
  Outlet,
  useLocation,
  useMatch,
  useMatches,
  useNavigate,
  useNavigationType,
} from "react-router";
import {
  BellIcon,
  CalendarIcon,
  ChatIcon,
  CompassIcon,
  HistoryIcon,
  HouseIcon,
  PlusIcon,
  SettingsIcon,
  UserIcon,
  type DuotoneIcon,
} from "../../components/icons/coolicons";
import { useOverlay } from "../../lib/overlay-history";
import { PageWaiting } from "../../components/common/Waiting";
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
import { BrowseRegionPicker } from "../../features/activities/components/BrowseRegionPicker";
import { useCategorySelectionSync } from "../../features/activities/hooks/useCategorySelection";
import { useSession, useSignOut } from "../../features/auth/api";
import { VerifyEmailBanner } from "../../features/auth/components/VerifyEmailBanner";
import { useApplySettings } from "../../features/settings/api";
import { BRAND_NAME } from "../../lib/brand";
import { cn } from "../../lib/cn";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { ActivityPanelHost } from "./ActivityPanelHost";

/**
 * Signed-in layout (web_architecture section 8, layout sample "Sidebar"). Floating glass
 * navigation: below 768 px a top bar (account drawer) and a five-item bottom bar; from 768 px an
 * 80 px icon rail; from 1280 px a 264 px sidebar with labels, Create activity and the account card.
 * Content max 1200 px.
 */

type NavKey =
  | "home"
  | "explore"
  | "create"
  | "notifications"
  | "chat"
  | "history"
  | "calendar"
  | "profile"
  | "settings";

/** `prefix`: also current on the pages below it (`/settings/appearance`). */
type NavItem = { key: NavKey; icon: DuotoneIcon; to?: string; prefix?: boolean };

/** Sidebar and rail order; an item without `to` has no page yet and shows "Coming soon". */
const NAV: NavItem[] = [
  { key: "home", icon: HouseIcon, to: "/" },
  { key: "explore", icon: CompassIcon, to: "/explore" },
  { key: "notifications", icon: BellIcon, to: "/notifications" },
  { key: "chat", icon: ChatIcon, to: "/chat", prefix: true },
  { key: "history", icon: HistoryIcon, to: "/history" },
  { key: "calendar", icon: CalendarIcon, to: "/calendar" },
  { key: "profile", icon: UserIcon },
  { key: "settings", icon: SettingsIcon, to: "/settings", prefix: true },
];

const byKey = (key: NavKey) => NAV.find((item) => item.key === key) as NavItem;
/** Phone bottom bar: Home, Explore, Create (in the middle), Chat, Notifications. */
const CREATE = { key: "create", icon: PlusIcon, to: "/create" } satisfies NavItem;
const BAR = [byKey("home"), byKey("explore"), CREATE, byKey("chat"), byKey("notifications")];
/** Phone account drawer: the destinations the bottom bar leaves out. */
const DRAWER = [byKey("profile"), byKey("history"), byKey("calendar"), byKey("settings")];

const profilePath = (username?: string | null) =>
  username ? `/u/${encodeURIComponent(username)}` : undefined;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
// Rail: icon only, label in a tooltip. Sidebar: icon and label in a pill row. Every row is 48 px, so
// the selection line can find its place from the row's number (ui-spec 8.1).
const SIDE_ITEM = cn(
  "pressable relative isolate flex h-12 items-center justify-center gap-3 rounded-full px-3 [--press-scale:0.98] xl:justify-start xl:px-4 xl:text-label [&_svg]:size-6 [&_svg]:shrink-0",
  FOCUS,
);
const BAR_ITEM = cn(
  "pressable flex min-h-12 w-full items-center justify-center rounded-full text-text [&_svg]:size-6 [&_svg]:shrink-0",
  FOCUS,
);
/** From one row to the next, in rem: the 48 px row and the 4 px gap of the list. */
const SIDE_STEP = 3.25;
const SIDE_LABEL = "sr-only xl:not-sr-only";

/** Whether the item's page, or with `prefix` a page below it, is open. */
const isCurrent = (item: NavItem, pathname: string) =>
  item.to !== undefined &&
  matchPath({ path: item.prefix ? `${item.to}/*` : item.to, end: true }, pathname) !== null;

/** One destination: a link when its page exists, otherwise a focusable "Coming soon" button. */
function Destination({
  item,
  place,
  dot = false,
  count = 0,
}: {
  item: NavItem;
  place: "side" | "bar";
  dot?: boolean;
  /** An unread count shown on the icon (0 shows nothing). */
  count?: number;
}) {
  const { t } = useAppTranslation();
  const [hint, setHint] = useState(false);
  // The tooltip trigger (Radix Slot) turns function props into strings, so NavLink gets plain
  // className and children; the active state comes from the router here instead.
  const active = isCurrent(item, useLocation().pathname);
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
              side && "aurora-side",
              side && !active && "text-text-muted hover:text-text focus-visible:text-text",
              "hover:bg-glass-fill active:bg-glass-fill-strong",
              active &&
                "bg-glass-fill-selected font-semibold text-text hover:bg-glass-fill-selected",
            )}
          >
            <span className="relative inline-flex">
              <Icon aria-hidden="true" />
              {dot && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface bg-teal"
                />
              )}
              {count > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-2 -right-2.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full border-2 border-surface bg-primary px-1 text-count text-primary-fg tabular-nums"
                >
                  {count > 9 ? "9+" : count}
                </span>
              )}
            </span>
            <span className={side ? SIDE_LABEL : "sr-only"}>{label}</span>
            {dot && <span className="sr-only">{t("nav:newMessages")}</span>}
            {count > 0 && (
              <>
                {" "}
                <span className="sr-only">{t("nav:unreadNotifications", { count })}</span>
              </>
            )}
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
          <Icon aria-hidden="true" />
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

/** Create activity: an outline button in the sidebar, a normal item in the rail (ui-spec 8.1). */
function SidebarCreate() {
  const { t } = useAppTranslation();
  const label = t("nav:createActivity");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <NavLink
          to="/create"
          className={cn(
            SIDE_ITEM,
            "mt-4 shrink-0 text-text-muted hover:bg-glass-fill hover:text-text focus-visible:text-text active:bg-glass-fill-strong aria-[current=page]:bg-glass-fill-selected aria-[current=page]:text-text",
            "max-xl:aurora-side xl:aurora-edge xl:border xl:border-input xl:font-semibold xl:text-text xl:hover:border-text",
          )}
        >
          <PlusIcon aria-hidden="true" />
          <span className={SIDE_LABEL}>{label}</span>
        </NavLink>
      </TooltipTrigger>
      <TooltipContent side="right" className="hidden md:block xl:hidden">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** The teal to violet line beside the open page's item; it stays, unseen, where it was last. */
function SelectionLine({ items }: { items: NavItem[] }) {
  const { pathname } = useLocation();
  const index = items.findIndex((item) => isCurrent(item, pathname));
  const [row, setRow] = useState(index);
  if (index >= 0 && index !== row) setRow(index);
  return (
    <span
      aria-hidden="true"
      data-selection-line
      className={cn("aurora-line", index < 0 && "opacity-0")}
      style={{ transform: `translateY(${Math.max(0, row) * SIDE_STEP}rem)` }}
    />
  );
}

/** Profile and Sign out, under the account card or the rail avatar. */
function AccountMenu({ name, email, username, onSignOut, signingOut }: AccountProps) {
  const { t } = useAppTranslation();
  const navigate = useNavigate();
  const triggerName = !username && name === email ? t("nav:account") : name;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "group pressable flex items-center justify-center gap-3 rounded-full p-1 text-left hover:bg-glass-fill data-[state=open]:bg-glass-fill xl:justify-start xl:p-2",
          FOCUS,
        )}
      >
        <Avatar name={triggerName} />
        {/* The button's name is the person: hidden visually in the rail, shown in the sidebar. */}
        <span className="sr-only flex-col xl:not-sr-only xl:flex xl:min-w-0">
          <span className="truncate text-label font-semibold">{triggerName}</span>{" "}
          {username && (
            <span className="truncate text-small text-text-muted group-hover:text-text group-active:text-text group-data-[state=open]:text-text">
              @{username}
            </span>
          )}
        </span>
      </DropdownMenuTrigger>
      {/* The menu is the list group: full-width rows. */}
      <DropdownMenuContent side="top" align="start" className="w-72 overflow-hidden rounded-lg p-0">
        <DropdownMenuLabel className="flex flex-col px-4 py-3">
          <span className="truncate text-text">{name}</span>
          <span className="truncate font-normal">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <ListRow
          asChild
          icon={UserIcon}
          label={t("nav:profile")}
          value={username ? undefined : t("common:comingSoon")}
          chevron
        >
          <DropdownMenuRowItem
            disabled={!username}
            onSelect={() => {
              const to = profilePath(username);
              if (to) void navigate(to);
            }}
          />
        </ListRow>
        <ListRow asChild icon={CalendarCheck} label={t("nav:hosted")} chevron>
          <DropdownMenuRowItem onSelect={() => void navigate("/hosted")} />
        </ListRow>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <ListRow asChild icon={LogOut} label={t("auth:action.signOut")} pending={signingOut}>
          <DropdownMenuRowItem disabled={signingOut} onSelect={onSignOut} />
        </ListRow>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type AccountProps = {
  name: string;
  email: string;
  username?: string | null;
  onSignOut: () => void;
  signingOut: boolean;
};

/** Phone account drawer from the top-left avatar (X style). */
function AccountDrawer({ name, email, username, onSignOut, signingOut }: AccountProps) {
  const { t } = useAppTranslation();
  const drawer = useOverlay();
  return (
    <Sheet open={drawer.open} onOpenChange={drawer.onOpenChange}>
      <SheetTrigger className={cn("pressable rounded-full p-1 hover:bg-glass-fill", FOCUS)}>
        <Avatar name={name} size="sm" />
        {/* Text, not aria-label: the visible initials must not contradict the name. */}
        <span className="sr-only">{t("nav:account")}</span>
      </SheetTrigger>
      <SheetContent side="left" closeLabel={t("common:close")} className="gap-6">
        <div className="flex flex-col gap-3 pr-10">
          <Avatar name={name} size="lg" />
          <div className="flex min-w-0 flex-col">
            <SheetTitle className="truncate text-h3">{name}</SheetTitle>
            <SheetDescription className="truncate">{email}</SheetDescription>
          </div>
        </div>
        {/* A link takes the place of the drawer in the history; destinations without a page yet still read "Coming soon". */}
        <ListGroup>
          <ListRow asChild icon={CalendarCheck} label={t("nav:hosted")} chevron>
            <Link replace to="/hosted" />
          </ListRow>
          {DRAWER.map((item) => {
            const to = item.key === "profile" ? profilePath(username) : item.to;
            return to ? (
              <ListRow key={item.key} asChild icon={item.icon} label={t(`nav:${item.key}`)} chevron>
                <Link replace to={to} />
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
            );
          })}
        </ListGroup>
        <ListGroup className="mt-auto">
          <ListRow
            icon={LogOut}
            label={t("auth:action.signOut")}
            pending={signingOut}
            disabled={signingOut}
            onClick={onSignOut}
          />
        </ListGroup>
      </SheetContent>
    </Sheet>
  );
}

/** The text wordmark (D-14, D-43), visible in every layout: 14 px in the 80 px rail, 22 px in the
 * sidebar, 17 px in the phone top bar. Never translated (`lib/brand.ts`). */
function Logo({ place }: { place: "panel" | "bar" }) {
  return (
    <NavLink
      to="/"
      className={cn(
        "rounded-full font-semibold whitespace-nowrap",
        place === "panel" ? "text-label xl:text-h2" : "text-h3",
        FOCUS,
      )}
    >
      {BRAND_NAME}
    </NavLink>
  );
}

/**
 * True once the first screen has rendered and the browser is idle (or after 1.5 s where there is
 * no idle callback). Everything the shell fetches for itself, such as the chat dot, the bell's
 * count and the offer pop-up, waits for this, and the code that makes the requests loads then too,
 * so none of it delays or weighs on the first screen (T-W4.04, T-W5.02).
 */
function useAfterFirstScreen(enabled: boolean): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const start = () => setReady(true);
    const handle =
      typeof requestIdleCallback === "function"
        ? requestIdleCallback(start, { timeout: 3_000 })
        : window.setTimeout(start, 1_500);
    return () => {
      if (typeof requestIdleCallback === "function") cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      setReady(false);
    };
  }, [enabled]);
  return ready;
}

/** The nav's "new messages" dot (T-W4.04). */
function useChatDot(account: string | undefined, ready: boolean): boolean {
  const client = useQueryClient();
  const [dot, setDot] = useState(false);
  useEffect(() => {
    if (!account || !ready) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import("../../features/chat/unread").then(({ watchUnread }) => {
      if (!cancelled) stop = watchUnread(client, account, setDot);
    });
    return () => {
      cancelled = true;
      stop?.();
      setDot(false);
    };
  }, [account, client, ready]);
  return dot;
}

/** The bell's unread count (T-W5.02). */
function useUnreadNotifications(account: string | undefined, ready: boolean): number {
  const client = useQueryClient();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!account || !ready) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import("../../features/notifications/watch").then(({ watchNotifications }) => {
      if (!cancelled) stop = watchNotifications(client, account, setCount);
    });
    return () => {
      cancelled = true;
      stop?.();
      setCount(0);
    };
  }, [account, client, ready]);
  return count;
}

const OfferPopup = lazy(() =>
  import("../../features/notifications/components/OfferPopup").then((m) => ({
    default: m.OfferPopup,
  })),
);

export function AppShell({ children }: { children?: ReactNode }) {
  const { t } = useAppTranslation();
  const display = useApplySettings();
  if (display.pending) {
    return display.failed ? (
      <div role="alert" className="p-6">
        <p>{t("errors:translation.loadFailed")}</p>
        <button type="button" className="underline" onClick={display.retry}>
          {t("common:retry")}
        </button>
      </div>
    ) : (
      <div aria-busy="true" className="min-h-dvh bg-bg">
        <PageWaiting />
      </div>
    );
  }
  return <SignedInShell>{children}</SignedInShell>;
}

/** The key is the route, so another chat or settings section keeps its page. */
function PageEnter({ children }: { children: ReactNode }) {
  const route = useMatches().at(-1)?.id;
  return <EnteredPage key={route}>{children}</EnteredPage>;
}

/** Where each page of the history was scrolled to when it was left, by the entry's key. */
const places = new Map<string, number>();

/**
 * A page fades in and rises 5 px after a navigation (ui-spec 3.7), not on the first screen. A new
 * page starts at its top. Going back returns to the place it was left at: the browser tries before
 * the page is drawn, when a long list is still missing.
 */
function EnteredPage({ children }: { children: ReactNode }) {
  const location = useLocation();
  const returning = useNavigationType() === "POP";
  // As it was opened: a filter or the activity panel changes the address, not the page.
  const [first] = useState(location.key === "default");
  const [top] = useState(() => (returning ? places.get(location.key) : first ? undefined : 0));
  useLayoutEffect(() => {
    if (top !== undefined) document.documentElement.scrollTop = top;
  }, [top]);
  // The clean-up runs while the page is still there.
  useLayoutEffect(
    () => () => void places.set(location.key, document.documentElement.scrollTop),
    [location.key],
  );
  return <div className={first ? undefined : "page-enter"}>{children}</div>;
}

function SignedInShell({ children }: { children?: ReactNode }) {
  useCategorySelectionSync();
  const { t } = useAppTranslation();
  const session = useSession();
  const signOut = useSignOut();
  const email = session.data?.email ?? "";
  const accountId = session.data?.id;
  const afterFirstScreen = useAfterFirstScreen(Boolean(accountId));
  const chatDot = useChatDot(accountId, afterFirstScreen);
  const unread = useUnreadNotifications(accountId, afterFirstScreen);
  // A chat room fills a phone screen: no top bar, no bottom bar (T-W4.04).
  const inRoom = useMatch("/chat/:slug") !== null;
  const account: AccountProps = {
    name: session.data?.display_name || email,
    email,
    username: session.data?.username,
    onSignOut: () => signOut.mutate(),
    signingOut: signOut.isPending,
  };

  const side = NAV.map((item) =>
    item.key === "profile" ? { ...item, to: profilePath(account.username) } : item,
  );

  return (
    <TooltipProvider>
      <div
        className={cn(
          "min-h-dvh bg-bg pt-[calc(3.5rem+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] text-text md:pt-0 md:pb-0 md:pl-26 xl:pl-72",
          inRoom && "max-md:pt-0 max-md:pb-0",
        )}
      >
        <a
          href="#main"
          className="sr-only z-50 rounded-full bg-surface px-4 py-2 text-text focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {t("nav:skipToContent")}
        </a>

        {/* Phone: top bar with the account drawer, the wordmark and the browse region. */}
        <GlassSurface asChild elevation="none">
          <header
            className={cn(
              "fixed inset-x-0 top-0 z-40 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 px-3 pt-[env(safe-area-inset-top)] md:hidden",
              inRoom && "hidden",
            )}
          >
            <div className="flex h-14 items-center">
              <AccountDrawer {...account} />
            </div>
            <div className="flex justify-center">
              <Logo place="bar" />
            </div>
            <div className="flex min-w-0 justify-end">
              <BrowseRegionPicker mode="sheet" />
            </div>
          </header>
        </GlassSurface>

        {/* Phone: floating bottom bar, clear of the home indicator. */}
        <GlassSurface asChild>
          <nav
            aria-label={t("nav:main")}
            className={cn(
              "fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 rounded-full p-1 md:hidden",
              inRoom && "hidden",
            )}
          >
            <ul className="grid grid-cols-5 items-center gap-1">
              {BAR.map((item) => (
                <li key={item.key}>
                  <Destination
                    item={item}
                    place="bar"
                    dot={item.key === "chat" && chatDot}
                    count={item.key === "notifications" ? unread : 0}
                  />
                </li>
              ))}
            </ul>
          </nav>
        </GlassSurface>

        {/* Tablet rail and desktop sidebar: one floating glass panel. */}
        <GlassSurface
          elevation="none"
          className="fixed top-3 bottom-3 left-3 z-40 hidden w-20 flex-col gap-1 overflow-y-auto rounded-xl p-3 md:flex xl:w-66 xl:p-4"
        >
          <div className="flex justify-center pt-1 pb-4 xl:justify-start xl:px-2">
            <Logo place="panel" />
          </div>
          <nav aria-label={t("nav:main")} className="relative">
            <SelectionLine items={side} />
            <ul className="flex flex-col gap-1">
              {side.map((item) => (
                <li key={item.key} className="flex flex-col">
                  <Destination
                    item={item}
                    place="side"
                    dot={item.key === "chat" && chatDot}
                    count={item.key === "notifications" ? unread : 0}
                  />
                </li>
              ))}
            </ul>
          </nav>
          <SidebarCreate />
          <div className="mt-auto flex flex-col pt-4">
            <AccountMenu {...account} />
          </div>
        </GlassSurface>

        {/* Desktop and tablet: browse region at the top right of the page (ADR 0027, ui-spec 8.1). */}
        <header className="mx-auto hidden w-full max-w-300 items-center justify-end px-6 pt-4 md:flex">
          <BrowseRegionPicker mode="popover" />
        </header>

        <main
          id="main"
          tabIndex={-1}
          className={cn("mx-auto w-full max-w-300 p-6 focus:outline-none", inRoom && "max-md:p-0")}
        >
          {signOut.isError && (
            <p role="alert" className="mb-4 text-danger">
              {t(errorKey(signOut.error, "errors:auth.signOutFailed"))}
            </p>
          )}
          {session.data?.email_verified === false && <VerifyEmailBanner email={email} />}
          <ActivityPanelHost>
            <PageEnter>{children ?? <Outlet />}</PageEnter>
          </ActivityPanelHost>
        </main>
        {afterFirstScreen && (
          <Suspense fallback={null}>
            <OfferPopup />
          </Suspense>
        )}
      </div>
    </TooltipProvider>
  );
}
