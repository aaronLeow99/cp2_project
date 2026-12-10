import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/*
 * Floating glass layer (ui-spec section 4): navigation bars, toolbars and other floating controls.
 * Content areas (activity text, tables, member lists) stay on solid surfaces; do not wrap them in
 * glass. Text on glass uses text or text-muted, never primary.
 */
export const glassVariants = cva("text-text", {
  variants: {
    density: {
      regular: "glass",
      /** Dialogs and sheets that hold content. */
      strong: "glass-strong",
    },
    elevation: {
      float: "shadow-float",
      control: "shadow-control",
      none: "",
    },
  },
  defaultVariants: { density: "regular", elevation: "float" },
});

type GlassSurfaceProps = ComponentProps<"div"> &
  VariantProps<typeof glassVariants> & {
    /** Render the child element (for example nav or header) with glass styles. */
    asChild?: boolean;
  };

export function GlassSurface({
  className,
  density,
  elevation,
  asChild = false,
  ...props
}: GlassSurfaceProps) {
  const Component = asChild ? Slot : "div";
  return <Component className={cn(glassVariants({ density, elevation }), className)} {...props} />;
}
