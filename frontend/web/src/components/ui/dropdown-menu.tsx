import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/**
 * Non-modal by default: a modal menu hides the rest of the page with aria-hidden while its
 * controls stay focusable (axe aria-hidden-focus). Esc, outside click and focus return still work.
 */
export function DropdownMenu({
  modal = false,
  ...props
}: ComponentProps<typeof MenuPrimitive.Root>) {
  return <MenuPrimitive.Root modal={modal} {...props} />;
}
export const DropdownMenuTrigger = MenuPrimitive.Trigger;
export const DropdownMenuGroup = MenuPrimitive.Group;

/** Glass menu that scales out of its trigger; rows use a light fill for hover and press. */
export function DropdownMenuContent({
  className,
  sideOffset = 8,
  ...props
}: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "glass-strong z-50 min-w-52 origin-(--radix-dropdown-menu-content-transform-origin) rounded-lg p-2 text-text shadow-overlay data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in data-[side=bottom]:[--pop-y:-8px] data-[side=left]:[--pop-x:8px] data-[side=right]:[--pop-x:-8px] data-[side=top]:[--pop-y:8px]",
          className,
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className,
  destructive = false,
  ...props
}: ComponentProps<typeof MenuPrimitive.Item> & { destructive?: boolean }) {
  return (
    <MenuPrimitive.Item
      className={cn(
        "flex min-h-11 cursor-default items-center gap-3 rounded-sm px-3 text-sm transition-colors outline-none select-none active:bg-glass-fill-strong data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-glass-fill [&_svg]:size-4",
        destructive && "text-danger",
        className,
      )}
      {...props}
    />
  );
}

/** Unstyled menu item for a glass list menu: `<ListRow asChild ...><DropdownMenuRowItem /></ListRow>`. */
export const DropdownMenuRowItem = MenuPrimitive.Item;

export function DropdownMenuLabel({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Label>) {
  return (
    <MenuPrimitive.Label
      className={cn("px-3 py-2 text-xs font-semibold text-text-muted", className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Separator>) {
  return (
    <MenuPrimitive.Separator className={cn("mx-2 my-1 h-px bg-glass-edge", className)} {...props} />
  );
}
