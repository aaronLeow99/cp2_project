import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useAppTranslation } from "../../lib/i18n";
import { endWait, RetryWaiting, startWait, WAIT_DELAY, WAIT_SLOW } from "../../lib/waiting";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";

/**
 * An area that waits for its content (ui-spec 3.7, 9.3). `children` is the skeleton, in the shape
 * of the content. Nothing shows for 300 ms; then the skeleton, with one faint light crossing it;
 * after 10 s one sentence and "Try again", which reads the missing data anew (`onRetry` when the
 * area waits for something else). "Loading" is only for a screen reader. The skeleton takes its place from the start and leaves as soon as the content is there.
 */
export function Waiting({
  children,
  onRetry,
  className,
}: {
  children: ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  const { t } = useAppTranslation();
  const retryData = use(RetryWaiting);
  const shape = useRef<HTMLDivElement>(null);
  const [slow, setSlow] = useState(false);
  const [round, setRound] = useState(0);

  // Before the first paint, and after the wait before this one has ended.
  useLayoutEffect(() => {
    const start = startWait();
    const left = Math.max(0, WAIT_DELAY - (performance.now() - start));
    shape.current?.style.setProperty("--wait-delay", `${left}ms`);
    return () => endWait(start);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), WAIT_SLOW);
    return () => window.clearTimeout(timer);
  }, [round]);

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)}>
      <div className={slow ? "flex flex-wrap items-center gap-3" : "sr-only"}>
        <p role="status">{slow ? t("common:waiting.slow") : t("common:waiting.status")}</p>
        {slow && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSlow(false);
              setRound((value) => value + 1);
              (onRetry ?? retryData)();
            }}
          >
            {t("common:waiting.tryAgain")}
          </Button>
        )}
      </div>
      <div ref={shape} aria-hidden="true" className="wait-delay starlight min-w-0">
        {children}
      </div>
    </div>
  );
}

/** The shape of a plain list: `count` rows of one height. */
export function SkeletonRows({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className={cn("h-14 rounded-md", className)} />
      ))}
    </div>
  );
}

/** The shape of a page nothing is known about yet: a title, a line and a few blocks. */
export function PageWaiting({ onRetry }: { onRetry?: () => void }) {
  return (
    // Inside a layout the page's own margin is already there.
    <Waiting onRetry={onRetry} className="mx-auto w-full max-w-300 p-6 [main_&]:p-0">
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-48 max-w-full" />
        <Skeleton className="h-5 w-80 max-w-full" />
        <div className="grid gap-4 pt-2 sm:grid-cols-2">
          <Skeleton className="h-40 rounded-lg" />
          <Skeleton className="h-40 rounded-lg max-sm:hidden" />
        </div>
      </div>
    </Waiting>
  );
}
