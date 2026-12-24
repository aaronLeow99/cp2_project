import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-small font-semibold",
  {
    variants: {
      variant: {
        neutral: "bg-surface-muted text-text-muted",
        primary: "bg-primary-soft text-primary",
        // Unread counts (ui-spec 5). The quiet one is for a muted chat.
        count: "min-w-5 justify-center bg-primary text-count text-primary-fg tabular-nums",
        "count-quiet":
          "min-w-5 justify-center border border-input text-count text-text-muted tabular-nums",
        success: "border border-success text-success",
        warning: "border border-warning text-warning",
        danger: "border border-danger text-danger",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
