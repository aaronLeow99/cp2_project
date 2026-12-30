import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";
import { PendingStar } from "./pending-star";

export const buttonVariants = cva(
  "pressable relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full text-label font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:not-aria-busy:opacity-50 aria-busy:cursor-progress [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "aurora-edge bg-primary text-primary-fg shadow-control hover:bg-primary-hover active:bg-primary-hover",
        secondary: "bg-glass-fill text-text hover:bg-glass-fill-strong active:bg-glass-fill-strong",
        outline:
          "border border-input bg-surface text-text shadow-control hover:border-text hover:bg-surface-muted active:border-text active:bg-surface-muted",
        ghost: "text-text hover:bg-glass-fill active:bg-glass-fill-strong",
        /** On an activity's cover, inside `PHOTO_SHADE` (glass.tsx). */
        photo: "glass-photo text-text hover:bg-surface active:bg-surface",
        danger:
          "bg-danger text-primary-fg shadow-control hover:bg-danger-hover active:bg-danger-hover",
        link: "text-primary underline underline-offset-4 hover:decoration-2",
      },
      size: {
        sm: "h-9 px-4",
        // ui-spec: 48 px controls on phones, 44 px from 768 px.
        md: "h-12 px-5 md:h-11",
        lg: "h-12 px-6",
        icon: "size-12 md:size-11",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    /** Render the child element (for example a link) with button styles. */
    asChild?: boolean;
    /** Shows the small star, sets aria-busy and blocks clicks. The label stays (ui-spec 4.2). */
    loading?: boolean;
  };

/**
 * Pill button (ui-spec). One primary button per view (web_architecture section 9). Icon-only
 * buttons need aria-label. States: hover, pressed (pressable), focus-visible, disabled, pending.
 * Pending is `loading`, or `aria-busy` where the button must keep the focus: a small star appears in
 * the padding after 300 ms, so the width does not change.
 */
export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    return (
      <Slot className={classes} {...props}>
        {children}
      </Slot>
    );
  }
  return (
    <button
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {(loading || props["aria-busy"] === true) && (
        <PendingStar
          className={
            size === "icon"
              ? "absolute top-1 right-1"
              : cn("absolute top-1/2 -mt-1.5", size === "sm" ? "left-0.5" : "left-1.5")
          }
        />
      )}
      {children}
    </button>
  );
}
