import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/*
 * tailwind-merge only knows Tailwind's default scales. Our shadow tokens (src/styles/globals.css)
 * are named, so without this it treats shadow-control and the others as colours and keeps both
 * when a caller overrides a component's shadow.
 */
const twMerge = extendTailwindMerge({
  extend: { theme: { shadow: ["control", "float", "overlay"] } },
});

/** Joins class names; later Tailwind classes win over earlier conflicting ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
