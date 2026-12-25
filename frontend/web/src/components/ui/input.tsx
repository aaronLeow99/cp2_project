import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

const field =
  "w-full border border-input bg-surface text-body text-text placeholder:text-text-muted transition-colors hover:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input aria-invalid:border-danger";

export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  // ui-spec: 48 px on phones, 44 px from 768 px; single-line fields are pills.
  return (
    <input
      type={type}
      className={cn(field, "h-12 rounded-full px-4 md:h-11", className)}
      {...props}
    />
  );
}

/** A native select in the shape of the Input. */
export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(field, "h-12 rounded-full px-4 md:h-11", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(field, "min-h-24 rounded-md px-4 py-3", className)} {...props} />;
}
