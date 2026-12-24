import { Copy, ExternalLink, PanelTop, Settings2 } from "lucide-react";
import { useRef, type ReactElement } from "react";
import { Link } from "react-router";
import { canShare, copyActivityLink } from "../../lib/activity-links";
import type { Schemas } from "../../lib/api";
import { useAppTranslation } from "../../lib/i18n";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "../ui/context-menu";

/**
 * The menu of an activity card (ui-spec 6.1): a right-click, a long press, or the keyboard's menu
 * key. Open is the card's own link, Copy link is in the panel, Open in new tab is a middle click and
 * Manage is on the activity's page, so nothing is only here.
 */
export function ActivityMenu({
  activity,
  onOpen,
  children,
}: {
  activity: Schemas["ActivityView"];
  /** Runs for an activation that does not go through the link's own click. */
  onOpen?: () => void;
  /** The card's link. */
  children: ReactElement;
}) {
  const { t } = useAppTranslation();
  const link = useRef<HTMLAnchorElement>(null);
  /** The panel takes the focus itself, so the closing menu must not give it back to the card. */
  const opened = useRef(false);
  const showing = useRef(false);
  const page = `/a/${activity.public_slug}`;

  async function copy() {
    // On demand: the cards are in the first download, the toasts are not.
    const [copied, { notify }] = await Promise.all([
      copyActivityLink(activity.public_slug),
      import("../ui/toast"),
    ]);
    if (copied) notify("success", t("home:card.linkCopied"));
    else notify("error", t("home:card.copyFailed"));
  }

  return (
    <ContextMenu onOpenChange={(open) => (showing.current = open)}>
      <ContextMenuTrigger
        ref={link}
        asChild
        onMouseDownCapture={(event) => {
          // Letting go after a long press is a click on the card too. It must not take the focus,
          // which would close the menu, and it opens nothing.
          if (showing.current) event.preventDefault();
        }}
        onClickCapture={(event) => {
          if (!showing.current || opened.current) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        aria-label={activity.title}
        onCloseAutoFocus={(event) => {
          if (opened.current) event.preventDefault();
          opened.current = false;
        }}
      >
        <ContextMenuItem
          onSelect={() => {
            opened.current = true;
            link.current?.click();
          }}
        >
          <PanelTop aria-hidden="true" />
          {t("home:card.open")}
        </ContextMenuItem>
        {canShare(activity, new Date()) && (
          <ContextMenuItem onSelect={() => void copy()}>
            <Copy aria-hidden="true" />
            {t("home:card.copyLink")}
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onSelect={() => {
            onOpen?.();
            window.open(page, "_blank", "noopener");
          }}
        >
          <ExternalLink aria-hidden="true" />
          {t("home:card.newTab")}
        </ContextMenuItem>
        {activity.viewer?.actions.includes("manage") && (
          <ContextMenuItem asChild>
            <Link to={`${page}/manage`}>
              <Settings2 aria-hidden="true" />
              {t("home:card.manage")}
            </Link>
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
