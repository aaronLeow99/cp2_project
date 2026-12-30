import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/*
 * tailwind-merge only knows Tailwind's default scales. Our shadow, type and animation tokens
 * (src/styles/globals.css) are named, so without this it takes shadow-control or text-body for a
 * colour: it would keep two shadows, and drop the size when a text colour follows it. It would also
 * keep two animations, and the one that comes last in the stylesheet would play.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      animate: [
        "fade-in",
        "fade-out",
        "zoom-in",
        "zoom-out",
        "slide-in-right",
        "slide-in-left",
        "slide-in-bottom",
        "slide-out-right",
        "slide-out-left",
        "slide-out-bottom",
        "pop-in",
        "pop-out",
      ],
      shadow: ["control", "float", "overlay"],
      text: ["display", "h1", "h2", "h3", "body", "label", "meta", "small", "count"],
    },
  },
});

/** Joins class names; later Tailwind classes win over earlier conflicting ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
