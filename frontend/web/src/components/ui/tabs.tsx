import * as TabsPrimitive from "@radix-ui/react-tabs";
import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { cn } from "../../lib/cn";

/** Tabs; arrow keys move between triggers. Keep the active tab in the URL (web AGENTS rule 4). */
export const Tabs = TabsPrimitive.Root;

/**
 * Scrolls a horizontally scrolling tab list so its active trigger is fully visible. Only the
 * list's own `scrollLeft` changes: `scrollIntoView` would also scroll the page.
 */
export function revealActiveTab(list: HTMLElement) {
  const active = list.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
  if (!active) return;
  const box = list.getBoundingClientRect();
  const tab = active.getBoundingClientRect();
  if (tab.left < box.left) list.scrollLeft -= box.left - tab.left;
  else if (tab.right > box.right) list.scrollLeft += tab.right - box.right;
}

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  const ref = useRef<HTMLDivElement>(null);
  // On mount (a tab opened from the URL), whenever the active trigger changes, and when the list
  // or a trigger changes size (the web fonts arrive after the first layout and widen the labels).
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const reveal = () => revealActiveTab(list);
    reveal();
    const changes = new MutationObserver(reveal);
    changes.observe(list, { subtree: true, attributeFilter: ["data-state"] });
    const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(reveal);
    sizes?.observe(list);
    list.querySelectorAll('[role="tab"]').forEach((tab) => sizes?.observe(tab));
    return () => {
      changes.disconnect();
      sizes?.disconnect();
    };
  }, []);
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn("inline-flex items-center gap-1 rounded-md bg-surface-muted p-1", className)}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex h-9 items-center justify-center rounded-sm px-3 text-sm font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-surface data-[state=active]:text-text data-[state=active]:shadow-control",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn("mt-3 focus-visible:outline-2 focus-visible:outline-ring", className)}
      {...props}
    />
  );
}
