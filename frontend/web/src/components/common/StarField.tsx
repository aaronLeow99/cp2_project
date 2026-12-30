import { useEffect, useRef } from "react";
import { cn } from "../../lib/cn";
import type { Sky } from "../../lib/star-field";

/**
 * The star field behind the top of Home and the sign-in panel (ui-spec 3.10). Drawn once, after the
 * first screen, then only moved by a very slow CSS transform; it stops while the page is hidden and
 * is still under reduced motion (globals.css, `star-field`). `negative` shows it as black stars in
 * light theme. The parent needs `relative isolate`, and text over it needs its own surface or
 * `sky-clear`.
 */
export function StarField({
  sky,
  negative = false,
  className,
}: {
  sky: Sky;
  negative?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let gone = false;
    const draw = () =>
      void import("../../lib/star-field").then(({ drawStarField }) => {
        if (gone) return;
        drawStarField(canvas, sky);
        canvas.dataset.drawn = "";
      });
    const idle = typeof requestIdleCallback === "function";
    const handle = idle
      ? requestIdleCallback(draw, { timeout: 2_000 })
      : window.setTimeout(draw, 500);
    const pause = () => canvas.toggleAttribute("data-paused", document.hidden);
    pause();
    document.addEventListener("visibilitychange", pause);
    return () => {
      gone = true;
      if (idle) cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [sky]);
  return (
    <div
      aria-hidden="true"
      data-star-field
      className={cn("pointer-events-none absolute -z-10 overflow-hidden", className)}
    >
      <canvas ref={ref} className={cn("star-field", negative && "star-field-negative")} />
    </div>
  );
}
