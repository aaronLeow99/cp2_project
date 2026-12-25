/** The glass of a menu; it grows out of its trigger (the origin is the component's). */
export const MENU_PANEL =
  "glass-strong z-50 min-w-52 rounded-lg p-2 text-text shadow-overlay data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in";

/** One row: a light fill for hover, focus and press. */
export const MENU_ITEM =
  "flex min-h-11 cursor-default items-center gap-3 rounded-sm px-3 text-body transition-colors outline-none select-none active:bg-glass-fill-strong data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-glass-fill [&_svg]:size-4";
