import { Slot, Slottable } from "@radix-ui/react-slot";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { Children, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { GlassSurface } from "./glass";

/*
 * Grouped list in glass (docs/design/refs/sample/glass-list.png, web_architecture section 10):
 * a large-radius glass group of rows; each row has a leading icon, a label and an optional
 * trailing value and chevron. Separators start at the label, not under the icon (globals.css,
 * `list-row-body`). Rows are buttons by default; `asChild` renders a router Link or a menu item
 * (`DropdownMenuRowItem`) as the row instead.
 */

/** A glass group of `ListRow`s, as a list. Inside a menu use the menu itself as the group. */
export function ListGroup({ className, children, ...props }: ComponentProps<"ul">) {
  return (
    <GlassSurface asChild elevation="control">
      <ul className={cn("flex flex-col overflow-hidden rounded-2xl", className)} {...props}>
        {Children.map(children, (row) => (row ? <li>{row}</li> : null))}
      </ul>
    </GlassSurface>
  );
}

const ROW = cn(
  "flex w-full cursor-default items-center gap-4 pl-4 text-left text-base text-text outline-none transition-colors select-none",
  "hover:bg-glass-fill active:bg-glass-fill-strong data-[highlighted]:bg-glass-fill",
  "focus-visible:bg-glass-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
  // Disabled rows (aria-disabled on buttons and links, data-disabled on menu items) stay
  // readable: muted text at full opacity, no fill.
  "aria-disabled:cursor-not-allowed aria-disabled:text-text-muted aria-disabled:hover:bg-transparent aria-disabled:active:bg-transparent",
  "data-[disabled]:text-text-muted data-[disabled]:hover:bg-transparent",
);

type ListRowProps = Omit<ComponentProps<"button">, "children"> & {
  icon: LucideIcon;
  label: ReactNode;
  /** Secondary value at the end of the row, for example a count or "Coming soon". */
  value?: ReactNode;
  /** A chevron for rows that open a page. */
  chevron?: boolean;
  /** Render the only child (a router Link or `DropdownMenuRowItem`) as the row. */
  asChild?: boolean;
  /** Display a fact without adding a button or a keyboard stop. */
  staticRow?: boolean;
  children?: ReactNode;
};

export function ListRow({
  icon: Icon,
  label,
  value,
  chevron = false,
  asChild = false,
  staticRow = false,
  disabled = false,
  className,
  onClick,
  children,
  ...props
}: ListRowProps) {
  const Component = asChild ? Slot : "button";
  // A disabled row stays focusable, so keyboard and screen reader users can still read it.
  function click(event: MouseEvent<HTMLButtonElement>) {
    if (disabled) event.preventDefault();
    else onClick?.(event);
  }
  const body = (
    <>
      <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.8} />
      <span
        data-slot="list-row-body"
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 self-stretch py-3 pr-4"
      >
        <span className="min-w-0 flex-1 break-words">{label}</span>
        {value !== undefined && " "}
        {value !== undefined && <span className="shrink-0 text-sm text-text-muted">{value}</span>}
        {chevron && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-text-muted" />}
      </span>
    </>
  );
  if (staticRow) {
    return (
      <div
        data-slot="list-row"
        className={cn(ROW, "select-text hover:bg-transparent active:bg-transparent", className)}
      >
        {body}
      </div>
    );
  }
  return (
    <Component
      data-slot="list-row"
      // Only set what applies: a menu item child sets its own aria-disabled, and an undefined
      // value passed through Slot would overwrite it.
      {...(asChild ? {} : { type: "button" as const })}
      {...(disabled ? { "aria-disabled": true } : {})}
      className={cn(ROW, className)}
      onClick={click}
      {...props}
    >
      {body}
      <Slottable>{children}</Slottable>
    </Component>
  );
}
