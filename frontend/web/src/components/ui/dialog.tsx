import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogOverlay({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      className={cn(
        "fixed inset-0 z-50 bg-overlay data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out",
        className,
      )}
      {...props}
    />
  );
}

type DialogContentProps = ComponentProps<typeof DialogPrimitive.Content> & {
  /** Accessible name of the close button (translated by the caller). */
  closeLabel: string;
  /** Use the caller's stylesheet for scroll locking under a strict CSP. */
  cssScrollLock?: boolean;
};

/**
 * Centred dialog in dense glass; it scales from the centre (there is no trigger origin to use).
 * Esc and the close button close it and focus returns to the trigger.
 */
export function DialogContent({
  className,
  children,
  closeLabel,
  cssScrollLock = false,
  ...props
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      {cssScrollLock ? (
        <div
          aria-hidden="true"
          className="pointer-events-auto fixed inset-0 z-50 animate-fade-in bg-overlay"
        />
      ) : (
        <DialogOverlay />
      )}
      <DialogPrimitive.Content
        data-css-scroll-lock={cssScrollLock ? "" : undefined}
        className={cn(
          "glass-strong fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-2xl p-6 text-text shadow-overlay data-[state=closed]:animate-zoom-out data-[state=open]:animate-zoom-in",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label={closeLabel}
          className="pressable absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-full text-text-muted hover:bg-glass-fill hover:text-text focus-visible:outline-2 focus-visible:outline-ring"
        >
          <X className="size-5" aria-hidden="true" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1 pr-10", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn("font-display text-xl font-semibold", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description className={cn("text-sm text-text-muted", className)} {...props} />
  );
}
