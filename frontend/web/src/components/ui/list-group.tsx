import { Slot, Slottable } from "@radix-ui/react-slot";
import { ChevronRight } from "lucide-react";
import {
  Children,
  type ComponentProps,
  type ComponentType,
  type MouseEvent,
  type ReactNode,
  type SVGProps,
} from "react";
import { cn } from "../../lib/cn";
import { PendingStar } from "./pending-star";

/*
 * Grouped list (web_architecture section 10): a large-radius solid group of rows (ui-spec 3.2: glass
 * is for navigation and controls, content is solid); each row has a leading icon, a label and an optional
 * trailing value and chevron. Separators start at the label, not under the icon (globals.css,
 * `list-row-body`). Rows are buttons by default; `asChild` renders a router Link or a menu item
 * (`DropdownMenuRowItem`) as the row instead.
 */

/** A group of `ListRow`s, as a list. Inside a menu use the menu itself as the group. */
export function ListGroup({ className, children, ...props }: ComponentProps<"ul">) {
  return (
    <ul
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border border-border bg-surface",
        className,
      )}
      {...props}
    >
      {Children.map(children, (row) => (row ? <li>{row}</li> : null))}
    </ul>
  );
}

const ROW = cn(
  "flex w-full cursor-default items-center gap-4 pl-4 text-left text-body text-text outline-none transition-colors select-none",
  "hover:bg-glass-fill active:bg-glass-fill-strong data-[highlighted]:bg-glass-fill",
  "focus-visible:bg-glass-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
  // Disabled rows (aria-disabled on buttons and links, data-disabled on menu items) stay
  // readable: muted text at full opacity, no fill.
  "aria-disabled:cursor-not-allowed aria-disabled:text-text-muted aria-disabled:hover:bg-transparent aria-disabled:active:bg-transparent",
  "data-[disabled]:text-text-muted data-[disabled]:hover:bg-transparent",
);

type ListRowProps = Omit<ComponentProps<"button">, "children"> & {
  /** A lucide icon, or a duotone one for a page of the navigation (ui-spec 3.5). */
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: ReactNode;
  /** One line under the label that says what the row opens. */
  description?: ReactNode;
  /** Secondary value at the end of the row, for example a count or "Coming soon". */
  value?: ReactNode;
  /** The row's action is running: the small star at its end, and `aria-busy`. */
  pending?: boolean;
  /** A chevron for rows that open a page. */
  chevron?: boolean;
  /** Render the only child (a router Link or `DropdownMenuRowItem`) as the row. */
  asChild?: boolean;
  children?: ReactNode;
};

export function ListRow({
  icon: Icon,
  label,
  description,
  value,
  pending = false,
  chevron = false,
  asChild = false,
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
  return (
    <Component
      data-slot="list-row"
      // Only set what applies: a menu item child sets its own aria-disabled, and an undefined
      // value passed through Slot would overwrite it.
      {...(asChild ? {} : { type: "button" as const })}
      {...(disabled ? { "aria-disabled": true } : {})}
      {...(pending ? { "aria-busy": true } : {})}
      className={cn(ROW, className)}
      onClick={click}
      {...props}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.8} />
      <span
        data-slot="list-row-body"
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 self-stretch py-3 pr-4"
      >
        <span className="min-w-0 flex-1 break-words">
          {label}
          {description !== undefined && " "}
          {description !== undefined && (
            <span className="block text-small text-text-muted">{description}</span>
          )}
        </span>
        {value !== undefined && " "}
        {value !== undefined && <span className="shrink-0 text-body text-text-muted">{value}</span>}
        {pending && <PendingStar />}
        {chevron && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-text-muted" />}
      </span>
      <Slottable>{children}</Slottable>
    </Component>
  );
}
