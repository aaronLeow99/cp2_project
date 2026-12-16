import * as TabsPrimitive from "@radix-ui/react-tabs";
import { useImperativeHandle, useLayoutEffect, useRef, type ComponentProps } from "react";
import { cn } from "../../lib/cn";

/** Tabs; arrow keys move between triggers. Keep the active tab in the URL (web AGENTS rule 4). */
export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ref, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  const listRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => listRef.current!, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    function keepActiveVisible() {
      if (!list || list.scrollWidth <= list.clientWidth) return;
      const active = list.querySelector('[role="tab"][data-state="active"]');
      if (!active) return;
      const viewport = list.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < viewport.left) list.scrollLeft += tab.left - viewport.left;
      else if (tab.right > viewport.right) list.scrollLeft += tab.right - viewport.right;
    }

    keepActiveVisible();
    const observer = new MutationObserver(keepActiveVisible);
    observer.observe(list, { attributes: true, attributeFilter: ["data-state"], subtree: true });
    // Web fonts and viewport changes can resize the triggers after their first layout.
    const resize =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(keepActiveVisible);
    resize?.observe(list);
    for (const tab of list.querySelectorAll('[role="tab"]')) resize?.observe(tab);
    return () => {
      observer.disconnect();
      resize?.disconnect();
    };
  }, []);

  return (
    <TabsPrimitive.List
      ref={listRef}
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
