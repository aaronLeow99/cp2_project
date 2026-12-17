import { matchLocale } from "@gatherx/i18n";
import {
  CalendarDays,
  ExternalLink,
  Lock,
  MapPin,
  Navigation,
  Signal,
  type LucideIcon,
} from "lucide-react";
import { createElement, type ReactNode } from "react";
import { categoryIcon, coverClasses } from "../../../components/common/category-visual";
import { Avatar } from "../../../components/ui/avatar";
import { Badge } from "../../../components/ui/badge";
import { Skeleton } from "../../../components/ui/skeleton";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay } from "../../../lib/time";
import { isCategoryCode, type Activity, type Category } from "../api";
import {
  isFull,
  level,
  moreNeeded,
  phase,
  seatShare,
  seatsLeft,
  timeSpan,
} from "../activity-facts";

/**
 * The activity page (T-W2.06), after the refined-mono prototype's "Detail" view: a cover in the
 * category tint, then the title, facts, description and host, and a side panel with price, seats
 * and the viewer's place. Members see the address and a Maps link; everyone else sees that the
 * address comes with a place (INV-20; the server leaves `address` and `maps_url` null for them).
 * The viewer's place and actions (T-W3.02) come in as `footer`: a bar below the content, across
 * the page, as in the prototype's Detail footer; the side panel holds information only.
 */
export function ActivityDetails({
  activity,
  category,
  area,
  joined,
  titleAction,
  memberContent,
  footer,
  now,
}: {
  activity: Activity;
  category: Category | undefined;
  /** The area as "State · Area", or null until the regions load. */
  area: string | null;
  /** Whether the viewer hosts or has a confirmed place: they see the payment note. */
  joined: boolean;
  /** The viewer's place and actions (`RsvpPanel`), below the content across the page. */
  titleAction?: ReactNode;
  memberContent?: ReactNode;
  footer: ReactNode;
  now: Date;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const categoryName = category
    ? isCategoryCode(category.code)
      ? t(`categories:${category.code}`)
      : category.name
    : "";
  const when = phase(activity, now);
  const full = isFull(activity);
  const badge = when === "cancelled" || when === "ended" ? when : full ? "full" : null;
  const venue = activity.venue;
  const skill = level(activity);

  return (
    <article className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div
        className={cn(
          "relative flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl sm:min-h-56",
          coverClasses(category?.cover_color_key),
        )}
      >
        {createElement(categoryIcon(category?.icon), {
          "aria-hidden": true,
          className: "size-9",
          strokeWidth: 1.75,
        })}
        <p className="font-display text-base font-medium">{categoryName}</p>
        {badge && (
          <Badge
            variant={badge === "full" ? "neutral" : "danger"}
            className="absolute top-3 left-3 bg-surface"
          >
            {t(`activity:status.${badge}`)}
          </Badge>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="min-w-0 flex-1 font-display text-3xl font-bold tracking-tight break-words sm:text-4xl">
              {activity.title}
            </h1>
            {titleAction}
          </div>

          <ul
            aria-label={t("activity:facts.label")}
            className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface"
          >
            <Fact icon={CalendarDays} title={formatDay(activity.starts_at, locale)}>
              <span className="tabular-nums">
                {timeSpan(activity.starts_at, activity.ends_at, locale)}
              </span>
              {` · ${t("activity:facts.timeZone")}`}
            </Fact>
            <Fact icon={MapPin} title={venue.name}>
              {[area, venue.location_precision === "area" ? t("activity:facts.approximate") : null]
                .filter(Boolean)
                .join(" · ")}
            </Fact>
            {venue.address ? (
              <Fact icon={Navigation} title={venue.address}>
                {venue.maps_url && (
                  <a
                    href={venue.maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 font-medium text-text underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {t("activity:facts.openMaps")}
                    <ExternalLink aria-hidden="true" className="size-4" strokeWidth={1.75} />
                  </a>
                )}
              </Fact>
            ) : (
              <Fact icon={Lock} title={t("activity:facts.addressHidden")} muted />
            )}
            <Fact
              icon={Signal}
              title={
                skill.kind === "all"
                  ? t("activity:facts.allLevels")
                  : skill.kind === "one"
                    ? t("activity:facts.levelOne", { level: skill.level })
                    : t("activity:facts.levelRange", { min: skill.min, max: skill.max })
              }
            >
              {t("activity:facts.levelHint")}
            </Fact>
          </ul>

          {activity.description.trim() !== "" && (
            <section aria-labelledby="activity-about" className="flex flex-col gap-2">
              <h2 id="activity-about" className="font-display text-xl font-bold tracking-tight">
                {t("activity:about")}
              </h2>
              {/* Plain text: line breaks kept, never HTML. */}
              <p className="text-base leading-relaxed break-words whitespace-pre-line text-text">
                {activity.description}
              </p>
            </section>
          )}

          <div className="flex items-center gap-3">
            <Avatar name={activity.organiser_name} />
            <div className="flex min-w-0 flex-col">
              <p className="font-semibold break-words text-text">
                {t("activity:host.by", { name: activity.organiser_name })}
              </p>
              <p className="text-sm text-text-muted">{t("activity:host.role")}</p>
            </div>
          </div>
        </div>

        <aside
          aria-label={t("activity:side.label")}
          className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5"
        >
          <SidePanel activity={activity} joined={joined} />
        </aside>
      </div>
      {memberContent}
      {footer}
    </article>
  );
}

function Fact({
  icon: Icon,
  title,
  muted = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  muted?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="flex gap-3 p-4">
      <Icon
        aria-hidden="true"
        className="mt-0.5 size-5 shrink-0 text-text-muted"
        strokeWidth={1.75}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className={cn("break-words", muted ? "text-text-muted" : "font-semibold text-text")}>
          {title}
        </p>
        {children && <div className="text-sm break-words text-text-muted">{children}</div>}
      </div>
    </li>
  );
}

/**
 * Price with its payment note, seats and the progress bar (the prototype's Detail side). The
 * payment note reaches only the host and confirmed members (the API leaves it null for others).
 */
function SidePanel({ activity, joined }: { activity: Activity; joined: boolean }) {
  const { t } = useAppTranslation();
  const price = formatPrice(activity.fee_minor_units, activity.currency);
  const left = seatsLeft(activity);
  const needed = moreNeeded(activity);
  const note = activity.payment_note?.trim();
  const fee = note
    ? note
    : activity.fee_minor_units <= 0
      ? t("activity:side.fee.none")
      : joined
        ? null
        : t("activity:side.fee.afterJoin");
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-baseline gap-1.5">
        <span className="font-display text-3xl font-bold tracking-tight tabular-nums">
          {price ?? t("activity:side.free")}
        </span>
        {price && <span className="text-sm text-text-muted">{t("activity:side.perPerson")}</span>}
      </p>
      {fee && <p className="text-sm break-words whitespace-pre-line text-text-muted">{fee}</p>}
      <p className="text-lg font-semibold tabular-nums">
        {t("activity:side.going", {
          confirmed: activity.confirmed_count,
          max: activity.max_players,
        })}
      </p>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-muted">
        {/* Computed width: the share of seats taken. */}
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${seatShare(activity)}%` }}
        />
      </div>
      <ul className="flex flex-col gap-1 text-sm text-text-muted tabular-nums">
        <li>
          {activity.waitlist_count > 0
            ? t("activity:side.seatsWaiting", { count: left, waiting: activity.waitlist_count })
            : t("activity:side.seats", { count: left })}
        </li>
        {needed > 0 && <li>{t("activity:side.moreNeeded", { count: needed })}</li>}
      </ul>
    </div>
  );
}

/** Loading placeholder in the page's shape, so nothing shifts when the activity arrives. */
export function ActivityDetailsSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6" aria-hidden="true">
      <Skeleton className="min-h-40 rounded-xl sm:min-h-56" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-9 w-3/4" />
          <Skeleton className="h-56 rounded-xl" />
        </div>
        <Skeleton className="h-56 rounded-xl" />
      </div>
    </div>
  );
}
