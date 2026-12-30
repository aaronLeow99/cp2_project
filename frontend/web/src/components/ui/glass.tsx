import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/*
 * Floating glass layer (ui-spec 3.2): navigation bars, toolbars and other floating controls.
 * Content areas (activity text, tables, member lists) stay on solid surfaces; do not wrap them in
 * glass. Text on glass uses text or text-muted, never primary.
 */
export const glassVariants = cva("text-text", {
  variants: {
    density: {
      regular: "glass",
      /** Menus, dialogs and sheets. */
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

/**
 * Around a round control on a photo (M2p, ui-spec 3.2): 35% black under its glass, because the photo
 * can be all white. Only while the photo shows (`data-photo`) in the box that is `group/photo`.
 */
export const PHOTO_SHADE = "rounded-full group-has-[[data-photo]]/photo:bg-photo-shade";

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
