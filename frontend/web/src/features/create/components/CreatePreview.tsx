import { matchLocale } from "@gatherx/i18n/metadata";
import { activityTimes, feeMinorUnits, type CreateValues } from "../../../lib/schemas";
import { createElement } from "react";
import { COVER_CLASSES, categoryIcon } from "../../../components/common/category-visual";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay, formatTime, formatTimeRange } from "../../../lib/time";
import { isCategoryCode, type Category } from "../../activities/api";
import { toInstant } from "../publish";
import { placeLine } from "../publish";

function useCategoryName(category: Category | undefined): string {
  const { t } = useAppTranslation();
  if (!category) return "";
  return isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name;
}

function usePrice(values: CreateValues): string {
  const { t } = useAppTranslation();
  const sen = feeMinorUnits(values);
  return (sen ? formatPrice(sen, "MYR") : null) ?? t("home:card.free");
}

/**
 * The activity card as people will see it, updated as the host types (refined-mono Create).
 * Not a link: nothing exists yet. Seats show the host's own seat when they play.
 */
export function CreatePreview({
  values,
  category,
  areaName,
}: {
  values: CreateValues;
  category: Category | undefined;
  areaName: string;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const price = usePrice(values);
  const categoryName = useCategoryName(category);
  const times = activityTimes(values, toInstant);
  const max = Number.isFinite(values.max_players) ? values.max_players : 0;
  return (
    <div className="flex flex-col gap-2.5">
      <div
        className={cn(
          "relative flex aspect-[16/10] flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-border pb-8",
          COVER_CLASSES,
        )}
      >
        {createElement(categoryIcon(category?.icon), { "aria-hidden": true, className: "size-7" })}
        <div className="font-display text-sm font-semibold">{categoryName}</div>
        <div
          className={cn(
            "absolute top-2 left-2 rounded-sm px-2 py-0.5 text-2xs font-bold",
            values.paid ? "bg-primary text-primary-fg" : "bg-surface text-text",
          )}
        >
          {price}
        </div>
        <div className="absolute inset-x-0 bottom-0 flex justify-between gap-2 bg-surface/85 px-2.5 py-1.5 text-2xs font-semibold text-text backdrop-blur-sm">
          <div>{t("home:card.joined", { confirmed: values.host_plays ? 1 : 0, max })}</div>
          <div>{times ? formatTime(times.starts_at, locale) : ""}</div>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="line-clamp-2 text-base leading-snug font-semibold break-words text-text">
          {values.title.trim() || t("activity:create.title")}
        </h3>
        <div className="text-sm text-text-muted">
          <div>
            {[times ? formatDay(times.starts_at, locale) : "", areaName]
              .filter(Boolean)
              .join(" · ")}
          </div>
          {/* As on the card: the level as text until the U1 LevelBadge. */}
          <div>{t(`common:levels.${values.level}`)}</div>
        </div>
      </div>
    </div>
  );
}

/** What the host checks before publishing: every choice in plain words. */
export function CreateSummary({
  values,
  category,
  areaName,
}: {
  values: CreateValues;
  category: Category | undefined;
  areaName: string;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const times = activityTimes(values, toInstant);
  const price = usePrice(values);
  const categoryName = useCategoryName(category);
  const note = values.paid ? values.payment_note.trim() : "";
  const rows: [string, string][] = [
    [t("activity:create.category"), categoryName],
    [
      t("activity:create.summary.when"),
      times ? formatTimeRange(times.starts_at, times.ends_at, locale) : "",
    ],
    [
      t("activity:create.summary.where"),
      placeLine(values.venue.trim(), values.address.trim(), areaName),
    ],
    [
      t("activity:create.summary.spots"),
      t("activity:create.summary.spotsValue", {
        min: values.min_players,
        max: values.max_players,
        waitlist: values.waitlist,
      }),
    ],
    [t("activity:create.summary.level"), t(`common:levels.${values.level}`)],
    [t("activity:create.summary.price"), note ? `${price} · ${note}` : price],
    [
      t("activity:create.summary.you"),
      t(values.host_plays ? "activity:create.summary.youPlay" : "activity:create.summary.youHost"),
    ],
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg font-semibold break-words">{values.title.trim()}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-muted">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-text-muted">
        {t(`activity:invites.${values.visibility ?? "public"}Hint`)}
      </p>
    </div>
  );
}
