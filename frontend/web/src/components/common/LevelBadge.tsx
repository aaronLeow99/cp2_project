import type { Schemas } from "../../lib/api";
import { cn } from "../../lib/cn";
import { useAppTranslation } from "../../lib/i18n";
import { LEVELS } from "./level-visual";

/**
 * LevelBadge (ui-spec 7.2): the activity's level as text on its gold, the same in both themes, with
 * one to three dots (none for All levels). The word is always there: two of the golds look alike to
 * some people, so the colour never carries the level alone.
 */
export function LevelBadge({
  level,
  className,
}: {
  level: Schemas["ActivityView"]["level"];
  className?: string;
}) {
  const { t } = useAppTranslation();
  const { fill, dots } = LEVELS[level];
  return (
    <span
      data-level={level}
      className={cn(
        "inline-flex min-h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-small font-semibold text-on-level",
        fill,
        className,
      )}
    >
      {t(`common:levels.${level}`)}
      {dots > 0 && (
        <span aria-hidden="true" className="flex gap-0.5">
          {Array.from({ length: dots }, (_, index) => (
            <span key={index} data-dot className="size-1 rounded-full bg-on-level" />
          ))}
        </span>
      )}
    </span>
  );
}
