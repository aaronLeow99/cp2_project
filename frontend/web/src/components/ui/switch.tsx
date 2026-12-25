import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

/** An on or off setting that takes effect at once. Name it with `aria-labelledby`. */
export function Switch({
  checked,
  onCheckedChange,
  className,
  ...props
}: Omit<ComponentProps<"button">, "onChange" | "onClick"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => {
        if (props["aria-disabled"] !== true) onCheckedChange(!checked);
      }}
      className={cn(
        "pressable relative inline-flex h-11 w-14 shrink-0 items-center rounded-full border border-border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-progress",
        checked ? "bg-text" : "bg-surface-muted",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          // At least 3:1 on the track, on and off, in both themes (WCAG 1.4.11).
          "block size-6 rounded-full shadow-control transition-transform motion-reduce:transition-none",
          checked ? "translate-x-[1.75rem] bg-surface" : "translate-x-1 bg-text-muted",
        )}
      />
    </button>
  );
}
