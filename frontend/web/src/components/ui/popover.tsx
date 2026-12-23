import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

export function PopoverContent({
  className,
  align = "center",
  sideOffset = 8,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "glass-strong z-50 w-72 origin-(--radix-popover-content-transform-origin) rounded-lg p-4 text-text shadow-overlay outline-none data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in data-[side=bottom]:[--pop-y:-8px] data-[side=left]:[--pop-x:8px] data-[side=right]:[--pop-x:-8px] data-[side=top]:[--pop-y:8px]",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
