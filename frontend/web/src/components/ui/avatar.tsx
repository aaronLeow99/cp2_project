import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

const avatarVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full bg-primary-soft font-semibold text-text select-none",
  {
    variants: {
      size: {
        sm: "size-8 text-small",
        md: "size-10 text-body",
        lg: "size-12 text-body",
      },
    },
    defaultVariants: { size: "md" },
  },
);

/**
 * Up to two initials: the first character of the first two words. An email uses its local part.
 * Works for scripts without spaces (a Chinese name gives its first character).
 */
export function initials(name: string): string {
  const base = name.includes("@") ? name.slice(0, name.indexOf("@")) : name;
  const words = base.split(/[\s._-]+/).filter(Boolean);
  const letters = words.slice(0, 2).map((word) => Array.from(word)[0] ?? "");
  return letters.join("").toLocaleUpperCase() || "?";
}

type AvatarProps = Omit<ComponentProps<"span">, "children"> &
  VariantProps<typeof avatarVariants> & {
    /** Display name or email the initials come from. */
    name: string;
  };

/**
 * Initials only until profile photos exist (W6). Decorative: the name is always shown or announced
 * by the surrounding control, so the avatar is hidden from assistive technology.
 */
export function Avatar({ name, size, className, ...props }: AvatarProps) {
  return (
    <span aria-hidden="true" className={cn(avatarVariants({ size }), className)} {...props}>
      {initials(name)}
    </span>
  );
}
