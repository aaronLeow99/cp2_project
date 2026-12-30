import { matchLocale } from "@gatherx/i18n/metadata";
import { activityTimes, feeMinorUnits, type WebFormValues } from "../../../lib/schemas";
import { ActivityCardFace } from "../../../components/common/ActivityCard";
import { ActivityPhoto } from "../../../components/common/ActivityPhoto";
import { LEVELS } from "../../../components/common/level-visual";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay, formatTime, formatTimeRange } from "../../../lib/time";
import { isCategoryCode, useTagCatalogue, type Category } from "../../activities/api";
import { toInstant } from "../details";
import { placeLine } from "../publish";

function useCategoryName(category: Category | undefined): string {
  const { t } = useAppTranslation();
  if (!category) return "";
  return isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name;
}

function usePrice(values: WebFormValues): string {
  const { t } = useAppTranslation();
  const sen = feeMinorUnits(values);
  return (sen ? formatPrice(sen, "MYR") : null) ?? t("home:card.free");
}

interface Shown {
  values: WebFormValues;
  category: Category | undefined;
  areaName: string;
  /** The address of the photo the activity will have. */
  photo: string | null;
}

/**
 * The activity card as people will see it, updated as the host types (refined-mono Create).
 * Not a link: nothing exists yet. Seats show the host's own seat when they play. The star cluster
 * is a sample: the real one is drawn from the activity's id, which the server gives on publishing.
 */
export function CreatePreview({ values, category, areaName, photo }: Shown) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const price = usePrice(values);
  const categoryName = useCategoryName(category);
  const starts = activityTimes(values, toInstant)?.starts_at;
  const max = Number.isFinite(values.max_players) ? values.max_players : 0;
  return (
    <div className="rounded-lg border border-border">
      <ActivityCardFace
        seed="preview"
        photo={photo}
        level={values.level}
        icon={category?.icon}
        category={categoryName}
        when={starts ? `${formatDay(starts, locale)} · ${formatTime(starts, locale)}` : ""}
        title={values.title.trim() || t("activity:create.title")}
        place={[areaName, price].filter(Boolean).join(" · ")}
        seats={t("home:card.joined", { confirmed: values.host_plays ? 1 : 0, max })}
      />
    </div>
  );
}

/** What the host checks before publishing: every choice in plain words. */
export function CreateSummary({ values, category, areaName, photo }: Shown) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const times = activityTimes(values, toInstant);
  const price = usePrice(values);
  const categoryName = useCategoryName(category);
  const note = values.paid ? values.payment_note.trim() : "";
  const meetingPoint = values.meeting_point.trim();
  const catalogue = useTagCatalogue(values.tags.length > 0).data;
  const tags = values.tags
    .map((code) => catalogue?.find((tag) => tag.code === code)?.labels[locale] ?? code)
    .join(", ");
  const rows: [string, string][] = [
    [t("activity:create.category"), categoryName],
    ...(tags ? [[t("activity:create.summary.tags"), tags] as [string, string]] : []),
    [
      t("activity:create.summary.when"),
      times ? formatTimeRange(times.starts_at, times.ends_at, locale) : "",
    ],
    [
      t("activity:create.summary.where"),
      placeLine(values.venue.trim(), values.address.trim(), areaName),
    ],
    ...(meetingPoint
      ? [[t("activity:create.meetingPoint"), meetingPoint] as [string, string]]
      : []),
    [
      t("activity:create.summary.spots"),
      t("activity:create.summary.spotsValue", {
        min: values.min_players,
        max: values.max_players,
        waitlist: values.waitlist,
      }),
    ],
    [t("activity:create.summary.level"), t(`common:levels.${values.level}`)],
    ...(values.teams_enabled
      ? [[t("activity:create.teams"), t("activity:create.summary.teams")] as [string, string]]
      : []),
    [t("activity:create.summary.price"), note ? `${price} · ${note}` : price],
    [
      t("activity:create.summary.you"),
      t(values.host_plays ? "activity:create.summary.youPlay" : "activity:create.summary.youHost"),
    ],
  ];
  return (
    <div className="flex flex-col gap-4">
      {photo && (
        <div
          className={cn(
            "relative aspect-video max-w-xs overflow-hidden rounded-xs border-b-2 border-(--level) bg-sky",
            LEVELS[values.level].scope,
          )}
        >
          <ActivityPhoto url={photo} seed="preview" icon={category?.icon} />
        </div>
      )}
      <p className="line-clamp-2 text-h3 wrap-anywhere">{values.title.trim()}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-muted">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-body text-text-muted">
        {t(`activity:invites.${values.visibility ?? "public"}Hint`)}
      </p>
    </div>
  );
}
