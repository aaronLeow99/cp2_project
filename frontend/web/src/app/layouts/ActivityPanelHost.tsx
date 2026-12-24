import type { Namespace } from "@gatherx/i18n/metadata";
import { matchLocale } from "@gatherx/i18n/metadata";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  openPanel,
  OpenPanelContext,
  PanelOpenerContext,
  type ActivityPanelOpener,
  type OpenActivityPanel,
} from "../../components/common/panel-link";
import { Dialog } from "../../components/ui/dialog";
import { PanelContent } from "../../components/ui/panel";
import { useReadActivity } from "../../features/activities/api";
import { ActivityPanelSkeleton } from "../../features/activities/components/ActivityPanelSkeleton";
import { loadTranslations, useAppTranslation } from "../../lib/i18n";
import { useReload } from "../../lib/reload";
import { page } from "../pages";

const TEXT: readonly Namespace[] = ["activity", "home", "categories"];
const code = () => import("../../features/activities/components/ActivityPanel");

/** Loading the whole page again opens the activity's own page: the panel has its address. */
function PanelWaiting() {
  const reload = useReload();
  return <ActivityPanelSkeleton onRetry={() => void reload()} />;
}

const PANEL = page(TEXT, async () => (await code()).ActivityPanel, <PanelWaiting />);

/**
 * Lets the cards of a page open the activity panel, and shows it over that page (panel-link.ts).
 * The page below stays as it is. Every way to close goes one step back in the history, so the
 * address, the list and its place are what they were.
 */
export function ActivityPanelHost({ children }: { children: ReactNode }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const location = useLocation();
  const navigate = useNavigate();
  const read = useReadActivity();
  const slug = openPanel(location);
  const [shown, setShown] = useState<OpenActivityPanel | null>(null);
  if (slug && slug !== shown?.slug) setShown({ slug, state: location.state });

  const card = useRef<HTMLElement>(null);
  const from = useCallback(
    () => (card.current?.isConnected ? card.current.getBoundingClientRect() : undefined),
    [],
  );
  /** The place in the history that is being left: a second press must not go back twice. */
  const left = useRef<string>(null);
  const close = useCallback(() => {
    if (left.current === location.key) return;
    left.current = location.key;
    void navigate(-1);
  }, [location.key, navigate]);

  const opener = useMemo<ActivityPanelOpener>(
    () => ({
      prepare: () => {
        void code().catch(() => undefined);
        void loadTranslations(locale, TEXT).catch(() => undefined);
      },
      read,
      from: (element) => {
        card.current = element;
      },
    }),
    [locale, read],
  );

  return (
    <PanelOpenerContext value={opener}>
      {children}
      <Dialog open={slug !== null} onOpenChange={(open) => !open && close()}>
        <PanelContent
          open={slug !== null}
          aria-label={t("home:card.panel")}
          aria-describedby={undefined}
          closeLabel={t("common:close")}
          from={from}
          onDismiss={close}
          onOpenAutoFocus={(event) => {
            // The panel itself, so its name is read and no button looks chosen.
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            giveFocusBack(card.current, shown?.slug);
          }}
        >
          <OpenPanelContext value={shown}>{PANEL}</OpenPanelContext>
        </PanelContent>
      </Dialog>
    </PanelOpenerContext>
  );
}

/** To the card, also when the list was drawn again meanwhile; else to the page's heading. */
function giveFocusBack(card: HTMLElement | null, slug: string | undefined) {
  const main = document.getElementById("main");
  const target =
    (card?.isConnected ? card : null) ??
    main?.querySelector<HTMLElement>(`a[href="/a/${CSS.escape(slug ?? "")}"]`) ??
    main?.querySelector<HTMLElement>("h1");
  if (target?.tagName === "H1") target.tabIndex = -1;
  target?.focus({ preventScroll: true });
}
