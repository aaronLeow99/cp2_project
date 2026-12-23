import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";
import { DialogOverlay } from "./dialog";

/**
 * A dialog in dense glass that slides in from an edge; on mobile, dialogs become bottom sheets.
 * The left sheet is the phone account drawer.
 */
export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export { DialogTitle as SheetTitle, DialogDescription as SheetDescription } from "./dialog";

const sheetVariants = cva(
  "glass-strong fixed z-50 flex flex-col gap-4 p-6 text-text shadow-overlay",
  {
    variants: {
      side: {
        left: "inset-y-0 left-0 h-full w-[min(20rem,85%)] rounded-r-2xl pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:animate-slide-out-left data-[state=open]:animate-slide-in-left",
        right:
          "inset-y-0 right-0 h-full w-[min(24rem,100%)] rounded-l-2xl data-[state=closed]:animate-slide-out-right data-[state=open]:animate-slide-in-right",
        bottom:
          "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:animate-slide-out-bottom data-[state=open]:animate-slide-in-bottom",
      },
    },
    defaultVariants: { side: "right" },
  },
);

type SheetContentProps = ComponentProps<typeof DialogPrimitive.Content> &
  VariantProps<typeof sheetVariants> & { closeLabel: string };

export function SheetContent({
  className,
  side,
  children,
  closeLabel,
  ...props
}: SheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content className={cn(sheetVariants({ side }), className)} {...props}>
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
