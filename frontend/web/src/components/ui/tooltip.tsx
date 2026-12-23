import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/** Wrap the app (or a page) once; tooltips share its delay. */
export function TooltipProvider({
  delayDuration = 300,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider delayDuration={delayDuration} {...props} />;
}

export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

/** Supplementary text only: never the sole label of a control (use aria-label for that). */
export function TooltipContent({
  className,
  sideOffset = 8,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "glass-strong z-50 origin-(--radix-tooltip-content-transform-origin) rounded-full px-3 py-1 text-xs text-text shadow-overlay data-[state=closed]:animate-pop-out data-[state=delayed-open]:animate-pop-in data-[state=instant-open]:animate-pop-in data-[side=bottom]:[--pop-y:-8px] data-[side=left]:[--pop-x:8px] data-[side=right]:[--pop-x:-8px] data-[side=top]:[--pop-y:8px]",
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}
