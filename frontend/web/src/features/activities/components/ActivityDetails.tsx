import { matchLocale } from "@gatherx/i18n/metadata";
import {
  CalendarDays,
  ExternalLink,
  Lock,
  UsersRound,
  MapPin,
  Navigation,
  Signal,
  type LucideIcon,
} from "lucide-react";
import { createElement, type ReactNode } from "react";
import { categoryIcon } from "../../../components/common/category-visual";
import { Avatar } from "../../../components/ui/avatar";
import { Badge } from "../../../components/ui/badge";
import { Skeleton } from "../../../components/ui/skeleton";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay, formatTime } from "../../../lib/time";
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
 * Details read the current activity projection. The server supplies capacity and venue
 * access, while the RSVP panel supplies the viewer's own actions.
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
  // A host who keeps their name private shows as a role, not by name (T-W6.01).
  const hostName = activity.organiser_hidden ? t("activity:host.hidden") : activity.organiser_name;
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
  const needed = moreNeeded(activity);
  const preStart = activity.status === "published" && when === "upcoming";
  const price = formatPrice(activity.fee_minor_units, activity.currency);

  return (
    <article className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex min-h-48 flex-col justify-between gap-6 rounded-xl border border-brand-panel-edge bg-brand-panel px-5 py-5 text-brand-panel-fg sm:min-h-64 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {createElement(categoryIcon(category?.icon), {
              "aria-hidden": true,
              className: "size-5 shrink-0",
            })}
            {categoryName && <p className="text-sm font-semibold break-words">{categoryName}</p>}
            {badge && (
              <Badge variant={badge === "full" ? "neutral" : "danger"} className="bg-surface">
                {t(`activity:status.${badge}`)}
              </Badge>
            )}
          </div>
          {titleAction && <div className="rounded-full bg-surface text-text">{titleAction}</div>}
        </div>
        <div className="flex flex-col items-start gap-2">
          <p className="max-w-full rounded-md border border-brand-panel-edge px-2.5 py-1 text-sm font-medium break-words">
            {formatDay(activity.starts_at, locale)}
          </p>
          <h1 className="text-3xl font-display font-bold tracking-tight break-words sm:text-4xl">
            {activity.title}
          </h1>
        </div>
      </header>

      <section aria-label={t("activity:summary.label")}>
        <dl className="grid grid-cols-3 gap-2.5 sm:gap-4">
          <SummaryCard label={t("activity:summary.time")}>
            <time dateTime={activity.starts_at}>{formatTime(activity.starts_at, locale)}</time>
          </SummaryCard>
          <SummaryCard label={t("activity:summary.spots")}>
            {activity.confirmed_count}/{activity.max_players}
          </SummaryCard>
          <SummaryCard label={t("activity:summary.price")}>
            <span>{price ?? t("activity:side.free")}</span>
            {price && (
              <span className="block text-xs font-normal text-text-muted">
                {t("activity:side.perPerson")}
              </span>
            )}
          </SummaryCard>
        </dl>
      </section>

      {preStart && needed > 0 && (
        <p
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-muted px-4 py-3 font-semibold text-text"
        >
          <UsersRound aria-hidden="true" className="size-5 shrink-0" />
          {t("activity:side.moreNeeded", { count: needed })}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <ul
            aria-label={t("activity:facts.label")}
            className="glass flex flex-col divide-y divide-border rounded-xl"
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
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-surface p-4">
            <Avatar name={hostName} />
            <div className="min-w-0">
              <p className="font-semibold break-words text-text">
                {activity.organiser_hidden
                  ? t("activity:host.hidden")
                  : t("activity:host.by", { name: activity.organiser_name })}
              </p>
              <p className="text-sm text-text-muted">{t("activity:host.role")}</p>
            </div>
          </div>
          <section
            aria-label={t("activity:side.label")}
            className="rounded-xl border border-border bg-surface p-4"
          >
            <SidePanel activity={activity} joined={joined} />
          </section>
        </aside>
      </div>
      {memberContent}
      {footer}
    </article>
  );
}

function SummaryCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface px-3 py-3 sm:p-4">
      <dt className="text-xs font-medium break-words text-text-muted sm:text-sm">{label}</dt>
      <dd className="mt-1 font-display text-lg leading-tight font-semibold break-words tabular-nums text-text sm:text-2xl">
        {children}
      </dd>
    </div>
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
  const left = seatsLeft(activity);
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
      {fee && <p className="text-sm break-words whitespace-pre-line text-text-muted">{fee}</p>}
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
      </ul>
    </div>
  );
}

/** Loading placeholder in the page's shape, so nothing shifts when the activity arrives. */
export function ActivityDetailsSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6" aria-hidden="true">
      <Skeleton className="min-h-48 rounded-xl sm:min-h-64" />
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-56 rounded-xl" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
