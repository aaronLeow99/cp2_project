import { useId, type ReactNode, type Ref } from "react";
import { cn } from "../../lib/cn";

/**
 * A choice between two or three short options, side by side (ui-spec 6, SegmentedControl). They
 * are real radio buttons: the arrow keys move and select, and a screen reader says "1 of 3".
 */
export function Segmented<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  invalid,
  describedBy,
  firstRef,
}: {
  legend: ReactNode;
  name: string;
  options: readonly { value: T; label: string }[];
  value: T | "";
  onChange: (value: T) => void;
  invalid?: boolean;
  describedBy?: string;
  /** The first option, for moving the focus here when the choice is missing. */
  firstRef?: Ref<HTMLInputElement>;
}) {
  const legendId = useId();
  return (
    <fieldset
      role="radiogroup"
      aria-labelledby={legendId}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      className="min-w-0"
    >
      <legend id={legendId} className="mb-2 text-label">
        {legend}
      </legend>
      <div
        className={cn(
          "inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border bg-surface-muted p-1",
          invalid && "border-danger",
        )}
      >
        {options.map((option, index) => (
          <label
            key={option.value}
            className="relative inline-flex min-h-11 min-w-18 flex-auto items-center justify-center rounded-md border border-transparent px-2.5 text-center text-label text-text-muted transition-colors hover:text-text has-checked:border-text has-checked:bg-surface has-checked:text-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:opacity-50 md:min-h-10 md:px-4"
          >
            {/* The input covers the option, so a click, a tap and a test all reach the real control. */}
            <input
              ref={index === 0 ? firstRef : undefined}
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
