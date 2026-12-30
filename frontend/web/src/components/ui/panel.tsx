import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useCallback, type ComponentProps } from "react";
import { cn } from "../../lib/cn";
import { PHOTO_SHADE } from "./glass";
import { dragToClose } from "./sheet-drag";

type PanelContentProps = ComponentProps<typeof DialogPrimitive.Content> & {
  /** The dialog's own state, so the scrim leaves together with the panel. */
  open: boolean;
  /** Accessible name of the close button (translated by the caller). */
  closeLabel: string;
  /** Closes the panel, for a drag; the dialog's own ways to close call `onOpenChange`. */
  onDismiss: () => void;
  /** Where the panel grows from on a wide screen; its own place when there is nothing. */
  from?: () => DOMRect | undefined;
};

/**
 * Something opened from a list (ui-spec 6.1, 7.2): centred from 768 px, a sheet from the bottom on a
 * phone, where the handle and whatever is marked `data-drag` pull it down to close it. The rest of
 * the content scrolls and never drags. Solid, because it holds text to read (ui-spec 3.2).
 */
export function PanelContent({
  className,
  children,
  open,
  closeLabel,
  onDismiss,
  from,
  ...props
}: PanelContentProps) {
  const attach = useCallback(
    (panel: HTMLDivElement | null) => {
      if (!panel) return;
      growFrom(panel, from?.());
      return dragToClose(panel, onDismiss);
    },
    [from, onDismiss],
  );
  return (
    <DialogPrimitive.Portal>
      {/* Not Radix's overlay: it locks the scrolling with a style tag, which the production CSP
          refuses. globals.css does that for `data-panel`. */}
      <div
        aria-hidden="true"
        data-state={open ? "open" : "closed"}
        className="pointer-events-auto fixed inset-0 z-50 bg-overlay data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in"
      />
      <DialogPrimitive.Content
        ref={attach}
        data-panel=""
        className={cn(
          "panel-motion group/photo fixed z-50 flex flex-col overflow-hidden border border-border bg-surface text-text shadow-overlay focus:outline-none",
          "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[90dvh] max-md:rounded-t-xl max-md:border-b-0 max-md:pb-[env(safe-area-inset-bottom)]",
          "md:top-1/2 md:left-1/2 md:max-h-[calc(100dvh-3rem)] md:w-[calc(100%-3rem)] md:max-w-xl md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl",
          className,
        )}
        {...props}
      >
        {children}
        <div
          data-drag
          aria-hidden="true"
          className="absolute inset-x-0 top-0 z-10 flex h-8 touch-none justify-center pt-2 md:hidden"
        >
          <span className="h-1.5 w-12 rounded-full bg-text-muted" />
        </div>
        <div className={cn("absolute top-3 right-3 z-20", PHOTO_SHADE)}>
          <DialogPrimitive.Close
            aria-label={closeLabel}
            className="glass-photo pressable flex size-11 items-center justify-center rounded-full text-text hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <X className="size-5" aria-hidden="true" />
          </DialogPrimitive.Close>
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** The start of the opening movement (`panel-motion` in motion.css), before the first paint. */
function growFrom(panel: HTMLElement, card: DOMRect | undefined) {
  if (!card) return;
  const x = card.left + card.width / 2 - window.innerWidth / 2;
  const y = card.top + card.height / 2 - window.innerHeight / 2;
  panel.style.setProperty("--from", `translate(${Math.round(x)}px, ${Math.round(y)}px)`);
  panel.style.setProperty("--from-scale", String(card.width / panel.offsetWidth || 1));
}
