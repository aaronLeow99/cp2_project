import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/** Form label; pass htmlFor, or wrap the control. */
export function Label({ className, htmlFor, ...props }: ComponentProps<"label">) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn("text-sm font-medium text-text", className)}
      {...props}
    />
  );
}
