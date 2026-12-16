import { matchLocale, type Locale } from "@gatherx/i18n";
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
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { formatDateTime, formatDay } from "../../../lib/time";
import { isCategoryCode, type Activity, type Category } from "../api";
import {
  isFull,
  level,
  moreNeeded,
  phase,
  seatShare,
  seatsLeft,
  timeSpan,
  waitlist,
  type Phase,
} from "../activity-facts";
import type { ViewerRole } from "../hooks/useViewerRole";

/**
 * The activity page (T-W2.06), after the refined-mono prototype's "Detail" view: a cover in the
 * category tint, then the title, facts, description and host, and a side panel with price, seats
 * and the viewer's place. Members see the address and a Maps link; everyone else sees that the
 * address comes with a place (INV-20; the server leaves `address` and `maps_url` null for them).
 * Read-only until T-W3.02 adds join, waitlist and cancel where the "place" block is.
 */
export function ActivityDetails({
  activity,
  category,
  area,
  role,
  now,
}: {
  activity: Activity;
  category: Category | undefined;
  /** The area as "State · Area", or null until the regions load. */
  area: string | null;
  /** Who the viewer is (`useViewerRole`); undefined while it loads. */
  role: ViewerRole | undefined;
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
          <h1 className="font-display text-3xl font-bold tracking-tight break-words sm:text-4xl">
            {activity.title}
          </h1>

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
          <SidePanel activity={activity} />
          <Place phase={when} full={full} role={role} locale={locale} />
        </aside>
      </div>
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

function SidePanel({ activity }: { activity: Activity }) {
  const { t } = useAppTranslation();
  const price = formatPrice(activity.fee_minor_units, activity.currency);
  const left = seatsLeft(activity);
  const needed = moreNeeded(activity);
  const queue = waitlist(activity);
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-baseline gap-1.5">
        <span className="font-display text-3xl font-bold tracking-tight tabular-nums">
          {price ?? t("activity:side.free")}
        </span>
        {price && <span className="text-sm text-text-muted">{t("activity:side.perPerson")}</span>}
      </p>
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
          {left > 0 ? t("activity:side.spotsLeft", { count: left }) : t("activity:side.noSpots")}
        </li>
        {needed > 0 && <li>{t("activity:side.moreNeeded", { count: needed })}</li>}
        <li>
          {queue.kind === "none"
            ? t("activity:side.noWaitlist")
            : queue.kind === "full"
              ? t("activity:side.waitlistFull")
              : t("activity:side.waitlistOpen", { count: queue.count, capacity: queue.capacity })}
        </li>
      </ul>
    </div>
  );
}

/**
 * One state at a time (ui-spec "Activity page footer"). A visitor with seats left sees nothing
 * here: that is where T-W3.02 puts the Join button.
 */
function Place({
  phase: when,
  full,
  role,
  locale,
}: {
  phase: Phase;
  full: boolean;
  role: ViewerRole | undefined;
  locale: Locale;
}) {
  const { t } = useAppTranslation();
  let text: string | null = null;
  if (when === "cancelled" || when === "ended") text = t(`activity:place.${when}`);
  else if (role && role.kind !== "visitor") {
    if (role.kind === "offered") {
      text = role.until
        ? t("activity:place.offered", { time: formatDateTime(role.until, locale) })
        : t("activity:place.offeredNoTime");
    } else {
      const keys: Record<Exclude<ViewerRole["kind"], "visitor" | "offered">, TranslationKey> = {
        host: "activity:place.host",
        member: "activity:place.member",
        waitlisted: "activity:place.waitlisted",
      };
      text = t(keys[role.kind]);
    }
  } else if (when === "started") text = t("activity:place.started");
  else if (full && role) text = t("activity:place.full");
  if (text === null) return null;
  return (
    <section aria-label={t("activity:place.label")} className="border-t border-border pt-4">
      <p className="font-semibold text-text">{text}</p>
    </section>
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
