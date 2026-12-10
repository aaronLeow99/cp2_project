import {
  CircleUser,
  Compass,
  LogOut,
  MessageCircle,
  Plus,
  Sparkles,
  User,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import { Button } from "../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip";
import { useSession, useSignOut } from "../../features/auth/api";
import { cn } from "../../lib/cn";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";

/**
 * Signed-in layout (web_architecture section 8). One navigation that CSS reshapes: bottom bar
 * below 768 px, 80 px icon rail from 768 px, 264 px sidebar from 1280 px. Content max 1200 px.
 */

type NavKey = "forYou" | "explore" | "create" | "chat" | "profile";

/** Destinations in order; one without `to` has no page yet and shows "Coming soon". */
const NAV: { key: NavKey; icon: LucideIcon; to?: string }[] = [
  { key: "forYou", icon: Sparkles, to: "/" },
  { key: "explore", icon: Compass },
  { key: "create", icon: Plus },
  { key: "chat", icon: MessageCircle },
  { key: "profile", icon: User },
];

const ITEM =
  "flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-md px-2 py-1 text-text-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:flex-none md:py-3 xl:flex-row xl:justify-start xl:gap-3 xl:px-3 [&_svg]:size-6 [&_svg]:shrink-0";
// Labels: small under the icon in the bottom bar, screen-reader only in the rail, beside the icon
// in the sidebar.
const LABEL = "text-2xs md:sr-only xl:not-sr-only xl:text-base";

function NavItem({ item }: { item: (typeof NAV)[number] }) {
  const { t } = useAppTranslation();
  const [hint, setHint] = useState(false);
  const label = t(`nav:${item.key}`);
  const Icon = item.icon;
  if (item.to) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <NavLink
            to={item.to}
            end
            className={({ isActive }) =>
              cn(
                ITEM,
                "hover:bg-surface-muted hover:text-text",
                isActive && "font-semibold text-primary hover:text-primary",
              )
            }
          >
            <Icon aria-hidden="true" />
            <span className={LABEL}>{label}</span>
          </NavLink>
        </TooltipTrigger>
        {/* Only the rail hides the label, so only the rail needs it as a tooltip. */}
        <TooltipContent side="right" className="hidden md:block xl:hidden">
          {label}
        </TooltipContent>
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
          className={cn(ITEM, "cursor-not-allowed opacity-60")}
          onClick={() => setHint(true)}
        >
          <Icon aria-hidden="true" />
          <span className={LABEL}>{label}</span>{" "}
          <span className="sr-only">{t("common:comingSoon")}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{t("common:comingSoon")}</TooltipContent>
    </Tooltip>
  );
}

export function AppShell() {
  const { t } = useAppTranslation();
  const session = useSession();
  const signOut = useSignOut();
  const name = session.data?.display_name ?? "";

  return (
    <TooltipProvider>
      <div className="min-h-dvh bg-bg pb-16 text-text md:pb-0 md:pl-20 xl:pl-66">
        <a
          href="#main"
          className="sr-only z-50 rounded-sm bg-surface px-4 py-2 text-text focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {t("nav:skipToContent")}
        </a>
        <div className="fixed inset-x-0 bottom-0 z-40 flex h-16 border-t border-border bg-surface md:inset-y-0 md:right-auto md:h-auto md:w-20 md:flex-col md:gap-6 md:border-t-0 md:border-r md:p-3 xl:w-66">
          <NavLink
            to="/"
            className="hidden items-center gap-3 rounded-md p-2 font-display text-xl font-bold focus-visible:outline-2 focus-visible:outline-ring md:flex md:justify-center xl:justify-start"
          >
            <span
              aria-hidden="true"
              className="grid size-9 place-items-center rounded-md bg-primary text-primary-fg"
            >
              G
            </span>
            {/* The link's name is the wordmark: hidden visually in the rail, shown in the sidebar. */}
            <span className="sr-only xl:not-sr-only">{t("common:appName")}</span>
          </NavLink>
          <nav aria-label={t("nav:main")} className="flex flex-1 md:flex-none">
            <ul className="flex flex-1 md:flex-col md:gap-1">
              {NAV.map((item) => (
                <li key={item.key} className="flex flex-1 md:flex-none">
                  <NavItem item={item} />
                </li>
              ))}
              {/* Account menu in the bottom bar and the rail; the sidebar shows it inline. */}
              <li className="flex flex-1 md:flex-none xl:hidden">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className={cn(ITEM, "hover:bg-surface-muted")}>
                      <CircleUser aria-hidden="true" />
                      <span className={LABEL}>{t("nav:account")}</span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="top" align="end">
                    <DropdownMenuLabel>{name}</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={signOut.isPending}
                      onSelect={() => signOut.mutate()}
                    >
                      <LogOut aria-hidden="true" />
                      {t("auth:action.signOut")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            </ul>
          </nav>
          <div className="mt-auto hidden flex-col gap-2 border-t border-border pt-4 xl:flex">
            <p className="truncate px-3 font-semibold">{name}</p>
            <Button
              variant="ghost"
              className="justify-start"
              loading={signOut.isPending}
              onClick={() => signOut.mutate()}
            >
              <LogOut aria-hidden="true" />
              {t("auth:action.signOut")}
            </Button>
          </div>
        </div>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-300 p-6 focus:outline-none">
          {signOut.isError && (
            <p role="alert" className="mb-4 text-danger">
              {t(errorKey(signOut.error, "errors:auth.signOutFailed"))}
            </p>
          )}
          <Outlet />
        </main>
      </div>
    </TooltipProvider>
  );
}
