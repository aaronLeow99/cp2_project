import { cn } from "../../lib/cn";

/**
 * The small twinkling star of something in progress (ui-spec 3.7): in a pending button, or beside
 * the words that say what is happening. It shows after 300 ms and takes the colour of the text.
 * Always decoration: the control has `aria-busy` or the words are there.
 */
export function PendingStar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-pending-star
      className={cn("wait-delay inline-block size-3 shrink-0", className)}
    >
      <span className="twinkle block size-full" />
    </span>
  );
}
