import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/**
 * One grey block with the final element's size, so nothing shifts when the data arrives. Put the
 * blocks of one area in a `Waiting`, which adds the delay, the light and the status text.
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div aria-hidden="true" className={cn("rounded-xs bg-surface-muted", className)} {...props} />
  );
}
