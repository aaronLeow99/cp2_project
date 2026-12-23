import { isCategoryCode, matchLocale } from "@gatherx/i18n/metadata";
import { createElement } from "react";
import { Link } from "react-router";
import type { Schemas } from "../../lib/api";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";
import { useAppTranslation } from "../../lib/i18n";
import { formatDay, formatTime } from "../../lib/time";
import { Skeleton } from "../ui/skeleton";
import { COVER_CLASSES, categoryIcon } from "./category-visual";

type Activity = Schemas["ActivityView"];
type Category = Schemas["CategoryView"];

/**
 * ActivityCard (web_architecture section 10, layout sample For You). A 16:10 cover in the
 * category's tint with the category icon and name (D-14: the tint never identifies a category
 * alone), the price, seats and start time; title, day and area below. The whole card is one link to
 * /a/:slug; its accessible name is its visible text, in reading order (WCAG 2.5.3). `onOpen` runs
 * when the link is activated (For You records the click). `state` is the link's history state
 * (where the page was opened from, for join attribution). `tag` marks an activity the viewer hosts
 * or has joined (Explore). The activity's level is text in the info area until U1 brings the gold
 * LevelBadge (ui-spec 7.2).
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
  const full = activity.confirmed_count >= activity.max_players;
  const slots = full
    ? `${t("home:card.full")} · ${t("home:card.waitlist", { count: activity.waitlist_count })}`
    : t("home:card.joined", { confirmed: activity.confirmed_count, max: activity.max_players });
  const time = formatTime(activity.starts_at, locale);
  const day = formatDay(activity.starts_at, locale);

  return (
    <Link
      to={`/a/${activity.public_slug}`}
      state={state}
      onClick={onOpen}
      className={cn(
        "group flex flex-col gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
        className,
      )}
    >
      <div
        className={cn(
          "relative flex aspect-[16/10] flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-border pb-8 transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100",
          COVER_CLASSES,
        )}
      >
        {/* pb-8 keeps the icon and name above the seat strip on 2-column phone cards. */}
        {createElement(categoryIcon(category?.icon), { "aria-hidden": true, className: "size-7" })}
        <div className="font-display text-sm font-semibold">{categoryName}</div>
        {/* Blocks, not spans: the link's name keeps a space between each piece. */}
        <div
          className={cn(
            "absolute top-2 left-2 rounded-xs px-2 py-0.5 text-2xs font-bold",
            activity.fee_minor_units > 0 ? "bg-primary text-primary-fg" : "bg-surface text-text",
          )}
        >
          {price}
        </div>
        {tag && (
          <div className="absolute top-2 right-2 rounded-xs bg-text px-2 py-0.5 text-2xs font-bold text-surface">
            {t(`home:card.${tag}`)}
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 flex justify-between gap-2 bg-surface/85 px-2.5 py-1.5 text-2xs font-semibold text-text backdrop-blur-sm">
          <div className={cn(full && "text-danger")}>{slots}</div>
          <div>{time}</div>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="line-clamp-2 text-base leading-snug font-semibold text-text">
          {activity.title}
        </h3>
        <div className="text-sm text-text-muted">
          <div>{day}</div>
          {areaName && <div className="break-words">{areaName}</div>}
          <div>{t(`common:levels.${activity.level}`)}</div>
        </div>
      </div>
    </Link>
  );
}

/** Loading placeholder with the card's shape. */
export function ActivityCardSkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden="true">
      <Skeleton className="aspect-[16/10] rounded-lg" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-3 w-2/5" />
    </div>
  );
}
