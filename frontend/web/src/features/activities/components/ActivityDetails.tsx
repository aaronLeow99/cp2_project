import { matchLocale } from "@gatherx/i18n/metadata";
import {
  CalendarDays,
  ExternalLink,
  Flag,
  Lock,
  UsersRound,
  MapPin,
  Navigation,
  Signal,
  type LucideIcon,
} from "lucide-react";
import { createElement, type ReactNode } from "react";
import { ActivityPhoto } from "../../../components/common/ActivityPhoto";
import { categoryIcon } from "../../../components/common/category-visual";
import { LEVELS } from "../../../components/common/level-visual";
import { LevelBadge } from "../../../components/common/LevelBadge";
import { Avatar } from "../../../components/ui/avatar";
import { Badge } from "../../../components/ui/badge";
import { Skeleton } from "../../../components/ui/skeleton";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { hanLang } from "../../../lib/han";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import { formatDay, formatTime } from "../../../lib/time";
import { isCategoryCode, type Activity, type Category } from "../api";
import { isFull, moreNeeded, phase, seatShare, seatsLeft, timeSpan } from "../activity-facts";

/** 16:9 as on the card, but no taller than 400 px, so a wide page still shows more than the photo. */
const COVER = "aspect-video max-h-100 w-full";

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
  notice,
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
  /** A control on the cover, at its top right corner. */
  titleAction?: ReactNode;
  /** A line under the summary, where a missing minimum is said too. */
  notice?: ReactNode;
  memberContent?: ReactNode;
  /** The viewer's place and actions (`RsvpPanel`), below the content across the page. */
  footer: ReactNode;
  now: Date;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  // A host who keeps their name private shows as a role, not by name (T-W6.01).
  const host = usePersonName()(activity.organiser_name, activity.organiser_deleted);
  const hostName = activity.organiser_hidden ? t("activity:host.hidden") : host;
  const categoryName = category
    ? isCategoryCode(category.code)
      ? t(`categories:${category.code}`)
      : category.name
    : "";
  const when = phase(activity, now);
  const full = isFull(activity);
  const badge = when === "cancelled" || when === "ended" ? when : full ? "full" : null;
  const venue = activity.venue;
  const needed = moreNeeded(activity);
  const preStart = activity.status === "published" && when === "upcoming";
  const price = formatPrice(activity.fee_minor_units, activity.currency);

  return (
    <article className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-3">
        <header
          className={cn(
            // One column of the page's width: the shape below would widen it with a long title.
            "group/photo relative grid grid-cols-1 grid-rows-[auto_1fr] overflow-hidden rounded-lg border-b-2 border-(--level) bg-sky",
            LEVELS[activity.level].scope,
          )}
        >
          {/* No icon in the star cluster: the title can be over it, and it is right below. */}
          <ActivityPhoto url={activity.cover_url} seed={activity.id} icon={null} />
          {/* The cover's shape. A long title makes it taller instead of being cut. */}
          <div aria-hidden="true" className={cn("col-start-1 row-span-2 row-start-1", COVER)} />
          {/* Above the veil, which reaches up to here when a long title fills a phone. */}
          <div className="relative z-10 col-start-1 row-start-1 flex flex-wrap justify-end gap-2 p-3 empty:hidden">
            {titleAction}
          </div>
          <div className="relative col-start-1 row-start-2 flex min-w-0 flex-col gap-1 self-end px-5 pt-2 pb-5 text-on-photo sm:px-8 sm:pb-7">
            <div
              aria-hidden="true"
              className="photo-veil pointer-events-none absolute inset-x-0 -top-16 bottom-0"
            />
            <p className="relative text-label break-words">
              {formatDay(activity.starts_at, locale)}
            </p>
            {/* Always in full. A long title is one step smaller below 1024 px (ui-spec 3.3). */}
            <h1
              lang={hanLang(activity.title)}
              className={cn(
                "relative",
                activity.title.length > 40 ? "text-h1 lg:text-display" : "text-display",
              )}
            >
              {activity.title}
            </h1>
          </div>
        </header>
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-1 flex min-w-0 items-center gap-2 text-label font-semibold">
            {createElement(categoryIcon(category?.icon), {
              "aria-hidden": true,
              className: "size-5 shrink-0",
            })}
            <span className="break-words">{categoryName}</span>
          </p>
          <LevelBadge level={activity.level} />
          {badge && (
            <Badge variant={badge === "full" ? "neutral" : "danger"} className="bg-surface">
              {t(`activity:status.${badge}`)}
            </Badge>
          )}
        </div>
      </div>

      <section aria-label={t("activity:summary.label")}>
        <dl className="flex flex-wrap gap-2.5 sm:gap-4">
          <SummaryCard label={t("activity:summary.time")}>
            <time dateTime={activity.starts_at}>{formatTime(activity.starts_at, locale)}</time>
          </SummaryCard>
          <SummaryCard label={t("activity:summary.spots")}>
            {activity.confirmed_count}/{activity.max_players}
          </SummaryCard>
          <SummaryCard label={t("activity:summary.price")}>
            <span>{price ?? t("activity:side.free")}</span>
            {price && (
              <span className="block text-small font-normal text-text-muted">
                {t("activity:side.perPerson")}
              </span>
            )}
          </SummaryCard>
        </dl>
      </section>

      {preStart && needed > 0 && (
        <p
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-muted px-4 py-3 font-semibold text-text"
        >
          <UsersRound aria-hidden="true" className="size-5 shrink-0" />
          {t("activity:side.moreNeeded", { count: needed })}
        </p>
      )}
      {notice}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <ul
            aria-label={t("activity:facts.label")}
            className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface"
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
                    className="inline-flex min-h-11 items-center gap-1.5 font-medium text-teal underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {t("activity:facts.openMaps")}
                    <ExternalLink aria-hidden="true" className="size-4" strokeWidth={1.75} />
                  </a>
                )}
              </Fact>
            ) : (
              <Fact icon={Lock} title={t("activity:facts.addressHidden")} muted />
            )}
            {/* The API leaves it out for everyone who may not see the address (INV-20). */}
            {activity.meeting_point && (
              <Fact icon={Flag} title={activity.meeting_point}>
                {t("activity:facts.meetingPoint")}
              </Fact>
            )}
            <Fact icon={Signal} title={<LevelBadge level={activity.level} className="mb-1" />}>
              {t("activity:facts.levelHint")}
            </Fact>
          </ul>

          {activity.description.trim() !== "" && (
            <section aria-labelledby="activity-about" className="flex flex-col gap-2">
              <h2 id="activity-about" className="text-h2">
                {t("activity:about")}
              </h2>
              {/* Plain text: line breaks kept, never HTML. */}
              <p className="text-body break-words whitespace-pre-line text-text">
                {activity.description}
              </p>
            </section>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-4">
            <Avatar name={hostName} />
            <div className="min-w-0">
              <p className="font-semibold break-words text-text">
                {activity.organiser_hidden
                  ? t("activity:host.hidden")
                  : t("activity:host.by", { name: host })}
              </p>
              <p className="text-body text-text-muted">{t("activity:host.role")}</p>
            </div>
          </div>
          <section
            aria-label={t("activity:side.label")}
            className="rounded-lg border border-border bg-surface p-4"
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

/** Never narrower than its longest word: a card that does not fit goes to the next line. */
function SummaryCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-min flex-1 basis-21 rounded-lg border border-border bg-surface px-3 py-3 sm:p-4">
      <dt className="text-small break-words text-text-muted sm:text-label">{label}</dt>
      <dd className="mt-1 text-h3 wrap-break-word text-text tabular-nums sm:text-h2">{children}</dd>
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
  title: ReactNode;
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
        {children && <div className="text-body break-words text-text-muted">{children}</div>}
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
      {fee && <p className="text-body break-words whitespace-pre-line text-text-muted">{fee}</p>}
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-muted">
        {/* The share of seats taken. */}
        <div
          className="progress-fill h-full bg-primary"
          style={{ transform: `scaleX(${seatShare(activity) / 100})` }}
        />
      </div>
      <ul className="flex flex-col gap-1 text-body text-text-muted tabular-nums">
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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Skeleton className={cn("rounded-lg", COVER)} />
        <Skeleton className="h-6 w-44 rounded-full" />
      </div>
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <Skeleton className="h-20 rounded-lg" />
        <Skeleton className="h-20 rounded-lg" />
        <Skeleton className="h-20 rounded-lg" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-56 rounded-lg" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-20 rounded-lg" />
          <Skeleton className="h-28 rounded-lg" />
        </div>
      </div>
    </div>
  );
}
