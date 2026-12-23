import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/** Loading placeholder with the final element's size, so nothing shifts when data arrives. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-xs bg-surface-muted", className)}
      {...props}
    />
  );
}
