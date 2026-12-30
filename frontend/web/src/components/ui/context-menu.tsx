import * as MenuPrimitive from "@radix-ui/react-context-menu";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";
import { MENU_ITEM, MENU_PANEL } from "./menu-styles";

/**
 * The menu of a right-click, a long press, the context menu key or Shift+F10 (ui-spec 6.1). Every
 * item is also reachable elsewhere, and one that cannot be used is left out. Not modal, for the
 * same reason as DropdownMenu.
 */
export function ContextMenu({
  modal = false,
  ...props
}: ComponentProps<typeof MenuPrimitive.Root>) {
  return <MenuPrimitive.Root modal={modal} {...props} />;
}
export const ContextMenuTrigger = MenuPrimitive.Trigger;

export function ContextMenuContent({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        collisionPadding={12}
        className={cn(
          MENU_PANEL,
          "origin-(--radix-context-menu-content-transform-origin)",
          className,
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

export function ContextMenuItem({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Item>) {
  return <MenuPrimitive.Item className={cn(MENU_ITEM, className)} {...props} />;
}
