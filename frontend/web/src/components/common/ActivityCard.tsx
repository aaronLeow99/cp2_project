import { isCategoryCode, matchLocale } from "@gatherx/i18n/metadata";
import { createElement, useMemo } from "react";
import { Link } from "react-router";
import type { Schemas } from "../../lib/api";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";
import { useAppTranslation } from "../../lib/i18n";
import { lightCard } from "../../lib/pointer-light";
import { starDust } from "../../lib/stars";
import { formatDay, formatTime } from "../../lib/time";
import { Skeleton } from "../ui/skeleton";
import { ActivityPlaceholder } from "./ActivityPlaceholder";
import { categoryIcon } from "./category-visual";
import { LEVELS } from "./level-visual";
import { LevelBadge } from "./LevelBadge";

type Activity = Schemas["ActivityView"];
type Category = Schemas["CategoryView"];

/** 220 px cards or wider; two columns on a phone (ui-spec 3.9). */
export const CARD_GRID =
  "grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:gap-5";

/**
 * The card's look, shared by the real card and the Create preview (ui-spec 7.2): a 16:9 picture with
 * a 2 px line in the level gold, then the info area with star dust in the same gold. The parts are
 * blocks, not spans, so the link's name keeps a space between them.
 */
export function ActivityCardFace({
  seed,
  level,
  icon,
  category,
  when,
  title,
  place,
  seats,
  tag,
}: {
  /** The activity id: its star cluster and dust are drawn from it. */
  seed: string;
  level: Activity["level"];
  icon: string | undefined;
  category: string;
  when: string;
  title: string;
  /** Area and price. */
  place: string;
  seats: string;
  tag?: string;
}) {
  const dust = useMemo(() => starDust(seed), [seed]);
  return (
    <div
      className={cn(
        "relative flex h-full flex-col overflow-hidden rounded-[calc(var(--radius-lg)-1px)] bg-surface text-left",
        LEVELS[level].scope,
      )}
    >
      {/* A card off the screen is not painted, which keeps the hover light smooth on a long page. The
          browser rounds such a box down to whole pixels, so it is one wider than the card. */}
      <div className="-mr-px flex flex-1 flex-col [contain-intrinsic-size:auto_330px] [content-visibility:auto]">
        <div className="relative aspect-video shrink-0 border-b-2 border-(--level)">
          <ActivityPlaceholder seed={seed} icon={icon} />
          {tag && (
            <div className="absolute top-2 right-2 rounded-full border border-border bg-surface px-2.5 py-0.5 text-2xs font-semibold text-text">
              {tag}
            </div>
          )}
        </div>
        <div className="relative flex flex-1 flex-col gap-2 p-3 sm:p-4">
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            fill="none"
            strokeLinecap="round"
            className="pointer-events-none absolute inset-0 size-full overflow-visible stroke-(--level)"
            strokeOpacity={0.06}
          >
            <path d={dust.fine} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <path d={dust.coarse} strokeWidth={3} vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="relative flex items-center gap-2 text-2xs font-semibold text-text-muted">
            {createElement(categoryIcon(icon), {
              "aria-hidden": true,
              className: "size-5 shrink-0",
            })}
            <div className="min-w-0 wrap-break-word">{category}</div>
          </div>
          <div className="relative flex flex-col gap-1">
            <div className="text-xs text-text-muted tabular-nums">{when}</div>
            <h3 className="line-clamp-2 text-base leading-snug font-semibold wrap-break-word text-text sm:text-lg">
              {title}
            </h3>
            <div className="text-xs wrap-break-word text-text-muted tabular-nums">{place}</div>
          </div>
          <div className="relative mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1">
            <LevelBadge level={level} />
            <div className="text-xs font-semibold text-text tabular-nums">{seats}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * ActivityCard (ui-spec 7.2). The whole card is one link to /a/:slug; its accessible name is its
 * visible text, in reading order (WCAG 2.5.3). `onOpen` runs when the link is activated (For You
 * records the click). `state` is the link's history state (where the page was opened from, for join
 * attribution). `tag` marks an activity the viewer hosts or has joined (Explore). Never the address,
 * a participant or an avatar (INV-20). Hover, focus and press light its edge (styles/aurora.css).
 */
export function ActivityCard({
  activity,
  category,
  areaName,
  onOpen,
  state,
  tag,
  className,
}: {
  activity: Activity;
  category: Category | undefined;
  areaName?: string;
  onOpen?: () => void;
  state?: unknown;
  tag?: "hosting" | "member";
  className?: string;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const categoryName = category
    ? isCategoryCode(category.code)
      ? t(`categories:${category.code}`)
      : category.name
    : "";
  const price = formatPrice(activity.fee_minor_units, activity.currency) ?? t("home:card.free");
  const seats =
    activity.confirmed_count >= activity.max_players
      ? `${t("home:card.full")} · ${t("home:card.waitlist", { count: activity.waitlist_count })}`
      : t("home:card.joined", { confirmed: activity.confirmed_count, max: activity.max_players });

  return (
    <Link
      to={`/a/${activity.public_slug}`}
      state={state}
      onClick={onOpen}
      onPointerEnter={lightCard}
      className={cn(
        "aurora-card block h-full rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
        className,
      )}
    >
      <div className="aurora-lift">
        <span aria-hidden="true" className="aurora-halo" />
        <span aria-hidden="true" className="aurora-near">
          <span data-light />
        </span>
        <ActivityCardFace
          seed={activity.id}
          level={activity.level}
          icon={category?.icon}
          category={categoryName}
          when={`${formatDay(activity.starts_at, locale)} · ${formatTime(activity.starts_at, locale)}`}
          title={activity.title}
          place={[areaName, price].filter(Boolean).join(" · ")}
          seats={seats}
          tag={tag && t(`home:card.${tag}`)}
        />
      </div>
    </Link>
  );
}

/** Loading placeholder with the card's shape. */
export function ActivityCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface" aria-hidden="true">
      <Skeleton className="aspect-video rounded-none" />
      <div className="flex flex-col gap-2 p-3 sm:p-4">
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-12" />
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-6 w-3/5 rounded-full" />
      </div>
    </div>
  );
}
