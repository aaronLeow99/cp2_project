import { isCategoryCode, matchLocale } from "@gatherx/i18n/metadata";
import { createElement, use } from "react";
import { Link, useLocation } from "react-router";
import type { Schemas } from "../../lib/api";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";
import { useAppTranslation } from "../../lib/i18n";
import { lightCard } from "../../lib/pointer-light";
import { formatDay, formatTime } from "../../lib/time";
import { Skeleton } from "../ui/skeleton";
import { ActivityMenu } from "./ActivityMenu";
import { ActivityPhoto } from "./ActivityPhoto";
import { useCardStars } from "./card-stars";
import { categoryIcon } from "./category-visual";
import { LEVELS } from "./level-visual";
import { LevelBadge } from "./LevelBadge";
import { PanelOpenerContext, panelState } from "./panel-link";

type Activity = Schemas["ActivityView"];
type Category = Schemas["CategoryView"];

/** "6/8 joined", or that it is full and how many wait. */
export function useSeats(activity: Activity): string {
  const { t } = useAppTranslation();
  return activity.confirmed_count >= activity.max_players
    ? `${t("home:card.full")} · ${t("home:card.waitlist", { count: activity.waitlist_count })}`
    : t("home:card.joined", { confirmed: activity.confirmed_count, max: activity.max_players });
}

/** 220 px cards or wider; two columns on a phone (ui-spec 3.9). */
export const CARD_GRID =
  "grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:gap-5";

/**
 * The card's look, shared by the real card and the Create preview (ui-spec 7.2): a 16:9 picture (the
 * host's photo or the star cluster) with a 2 px line in the level gold, then the info area with star
 * dust in the same gold. The parts are blocks, not spans, so the link's name keeps a space between
 * them.
 */
export function ActivityCardFace({
  seed,
  photo,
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
  /** The address of the host's photo; without one the star cluster shows. */
  photo?: string | null;
  level: Activity["level"];
  icon: string | undefined;
  category: string;
  when: string;
  title: string;
  /** Area and price. */
  place: string;
  seats: string;
  /**
   * The viewer's own place. Beside the category, and under it where the card is narrow: on the
   * picture it could cover the category icon, whose place differs for every activity.
   */
  tag?: string;
}) {
  const stars = useCardStars();
  return (
    <div
      className={cn(
        "relative flex h-full flex-col overflow-hidden rounded-[calc(var(--radius-lg)-1px)] bg-surface text-left",
        LEVELS[level].scope,
      )}
    >
      <div className="relative aspect-video shrink-0 border-b-2 border-(--level) bg-sky">
        <ActivityPhoto url={photo} seed={seed} icon={icon} />
      </div>
      <div className="relative flex flex-1 flex-col gap-2 p-3 sm:p-4">
        {stars && <stars.StarDust seed={seed} />}
        <div className="relative flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-small font-semibold">
          <div className="flex min-w-0 items-center gap-2 text-text-muted">
            {createElement(categoryIcon(icon), {
              "aria-hidden": true,
              className: "size-5 shrink-0",
            })}
            <div className="min-w-0 wrap-break-word">{category}</div>
          </div>
          {tag && (
            <div className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-text">
              {tag}
            </div>
          )}
        </div>
        <div className="relative flex flex-col gap-1">
          <div className="text-meta text-text-muted tabular-nums">{when}</div>
          <h3 className="line-clamp-2 text-h3 text-text">{title}</h3>
          <div className="text-meta wrap-break-word text-text-muted tabular-nums">{place}</div>
        </div>
        <div className="relative mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1">
          <LevelBadge level={level} />
          <div className="text-meta font-semibold text-text tabular-nums">{seats}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * ActivityCard (ui-spec 7.2). The whole card is one link to /a/:slug; its accessible name is its
 * visible text, in reading order (WCAG 2.5.3). A click opens the activity panel over the list; a
 * middle click, a click with a modifier key and a new tab open the page (panel-link.ts). A
 * right-click or a long press opens the menu. `onOpen` runs when the link is activated (For You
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
  const seats = useSeats(activity);
  const panel = use(PanelOpenerContext);
  const { pathname, search } = useLocation();
  const slug = activity.public_slug;
  const page = `/a/${slug}`;

  const card = (
    <Link
      {...(panel
        ? { to: { pathname, search }, mask: page, state: panelState(state, slug), replace: false }
        : { to: page, state })}
      onClick={(event) => {
        onOpen?.();
        panel?.from(event.currentTarget);
      }}
      onFocus={panel?.prepare}
      onPointerDown={(event) => {
        // A finger that starts to scroll also presses, so only a mouse reads ahead.
        if (event.pointerType === "mouse" && event.button === 0) panel?.read(slug);
      }}
      onPointerEnter={(event) => {
        lightCard(event);
        panel?.prepare();
      }}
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
          photo={activity.cover_url}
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
  return (
    <ActivityMenu activity={activity} onOpen={onOpen}>
      {card}
    </ActivityMenu>
  );
}

/** Loading placeholder with the card's shape. The star drawings load meanwhile. */
export function ActivityCardSkeleton() {
  useCardStars();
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
