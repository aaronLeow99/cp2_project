import type { Locale } from "@gatherx/i18n";
import {
  ArrowUpRight,
  CalendarDays,
  Clock3,
  ListOrdered,
  MapPin,
  Signal,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { createElement, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { categoryIcon, coverClasses } from "../../../components/common/category-visual";
import { Avatar } from "../../../components/ui/avatar";
import { GlassSurface } from "../../../components/ui/glass";
import { ListGroup, ListRow } from "../../../components/ui/list-group";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDateTime, formatDay, formatTime, formatTimeRange } from "../../../lib/time";
import type { MyRsvp } from "../../rsvp/api";
import { activityFacts, holdsPlace } from "../activity-facts";
import { isCategoryCode, type Activity, type Category } from "../api";

type Place = Pick<MyRsvp, "status" | "offer_expires_at">;

function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-surface px-2 py-3 text-center sm:px-4">
      <dt className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-text-muted sm:text-sm">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {label}
      </dt>
      <dd className="mt-1 text-base font-semibold wrap-break-word tabular-nums sm:text-lg">
        {value}
      </dd>
    </div>
  );
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <span className="flex flex-col gap-1">
      <span className="text-xs font-medium text-text-muted">{title}</span>
      <span className="text-sm wrap-break-word">{children}</span>
    </span>
  );
}

function waitlistText(
  activity: Activity,
  full: boolean,
  t: ReturnType<typeof useAppTranslation>["t"],
) {
  if (activity.waitlist_capacity === 0) return t("activity:noWaitlist");
  const used = activity.waitlist_count;
  const capacity = activity.waitlist_capacity;
  return full ? t("activity:waitlistFull", { used, capacity }) : `${used}/${capacity}`;
}

type Props = {
  activity: Activity;
  category?: Category;
  area?: string;
  place?: Place | null;
  pinHost?: boolean;
  placeError?: ReactNode;
};

export function ActivityDetails({ activity, category, area, place, pinHost, placeError }: Props) {
  const { t, i18n } = useAppTranslation();
  const locale = i18n.language as Locale;
  const [now] = useState(Date.now);
  const { cancelled, ended, full, needed, waitlistFull } = activityFacts(activity, now);
  const categoryName =
    category && isCategoryCode(category.code)
      ? t(`categories:${category.code}`)
      : (category?.name ?? t("activity:unknownCategory"));
  const coverIcon = categoryIcon(category?.icon);
  const address = activity.venue.address;
  const hostLabel = t("activity:host");
  const hostName = activity.organiser_name || hostLabel;
  const placeText =
    place?.status === "confirmed"
      ? t("activity:confirmed")
      : place?.offer_expires_at
        ? t("activity:offered", { deadline: formatDateTime(place.offer_expires_at, locale) })
        : t("activity:offerPending");

  return (
    <article
      className={cn(
        "mx-auto max-w-5xl gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_18rem]",
        pinHost && "pb-20 md:pb-0",
      )}
    >
      <div className="min-w-0 space-y-4">
        <header
          className={cn(
            "relative isolate flex min-h-64 flex-col justify-between gap-12 overflow-hidden rounded-2xl p-5 sm:min-h-72 sm:p-8",
            coverClasses(category?.cover_color_key),
          )}
        >
          {createElement(coverIcon, {
            "aria-hidden": true,
            className:
              "pointer-events-none absolute top-4 right-2 -z-10 size-40 opacity-10 sm:right-6 sm:size-52",
            strokeWidth: 1.25,
          })}
          <div className="flex items-center gap-2 text-sm font-semibold">
            {createElement(coverIcon, { "aria-hidden": true, className: "size-5 shrink-0" })}
            {categoryName}
          </div>
          <div className="space-y-3">
            <time
              dateTime={activity.starts_at}
              className="inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-xs font-medium text-text"
            >
              <CalendarDays aria-hidden="true" className="size-4" />
              {formatDay(activity.starts_at, locale)}
            </time>
            <h1 className="font-display text-3xl leading-tight font-bold wrap-break-word sm:text-4xl">
              {activity.title}
            </h1>
          </div>
        </header>

        <dl className="grid grid-cols-3 gap-2 sm:gap-3">
          <Stat
            icon={Clock3}
            label={t("activity:start")}
            value={formatTime(activity.starts_at, locale)}
          />
          <Stat
            icon={Users}
            label={t("activity:players")}
            value={`${activity.confirmed_count}/${activity.max_players}`}
          />
          <Stat
            icon={Wallet}
            label={t("activity:price")}
            value={formatPrice(activity.fee_minor_units, activity.currency) ?? t("activity:free")}
          />
        </dl>

        {cancelled || ended || full || needed > 0 ? (
          <p
            className={cn(
              "flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-semibold",
              cancelled && "text-danger",
            )}
          >
            <Users aria-hidden="true" className="size-5 shrink-0" />
            {cancelled
              ? t("activity:cancelled")
              : ended
                ? t("activity:ended")
                : full
                  ? t("activity:full")
                  : t("activity:needed", { count: needed })}
          </p>
        ) : null}

        <ListGroup>
          <ListRow
            staticRow
            icon={Clock3}
            label={
              <Fact title={t("activity:when")}>
                {formatTimeRange(activity.starts_at, activity.ends_at, locale)}
              </Fact>
            }
          />
          <ListRow
            staticRow
            icon={MapPin}
            label={
              <Fact title={t("activity:venue")}>
                <span className="block">{activity.venue.name}</span>
                {area && <span className="block text-text-muted">{area}</span>}
                {activity.venue.location_precision === "area" && (
                  <span className="block text-text-muted">{t("common:approximateArea")}</span>
                )}
              </Fact>
            }
          />
          {address && (
            <ListRow
              staticRow
              icon={MapPin}
              label={<Fact title={t("activity:address")}>{address}</Fact>}
            />
          )}
          {address && activity.maps_url && (
            <ListRow
              asChild
              icon={ArrowUpRight}
              label={t("activity:maps")}
              className="cursor-pointer scroll-mb-40 md:scroll-mb-6"
            >
              <Link to={activity.maps_url} reloadDocument />
            </ListRow>
          )}
          <ListRow
            staticRow
            icon={Signal}
            label={
              <Fact title={t("activity:level")}>
                {activity.skill_min === activity.skill_max
                  ? activity.skill_min
                  : t("activity:range", { min: activity.skill_min, max: activity.skill_max })}
              </Fact>
            }
          />
          <ListRow
            staticRow
            icon={ListOrdered}
            label={
              <Fact title={t("activity:waitlist")}>{waitlistText(activity, waitlistFull, t)}</Fact>
            }
          />
        </ListGroup>

        {activity.description && (
          <section className="space-y-2 rounded-2xl border border-border bg-surface p-4">
            <h2 className="font-display text-lg font-semibold">{t("activity:about")}</h2>
            <p className="text-sm wrap-break-word whitespace-pre-wrap">{activity.description}</p>
          </section>
        )}
      </div>

      <div className="mt-4 flex min-w-0 flex-col gap-4 lg:mt-0">
        <GlassSurface
          elevation="control"
          className={cn(
            "flex min-w-0 items-center gap-3 rounded-2xl p-4",
            pinHost &&
              "max-md:fixed max-md:inset-x-3 max-md:bottom-[calc(4rem+max(0.75rem,env(safe-area-inset-bottom)))] max-md:z-30 max-md:p-3",
          )}
        >
          <Avatar name={hostName} />
          <div className="min-w-0">
            {activity.organiser_name && (
              <p className="text-xs font-medium text-text-muted">{hostLabel}</p>
            )}
            <p className={cn("font-semibold wrap-anywhere", pinHost && "max-md:truncate")}>
              {hostName}
            </p>
          </div>
        </GlassSurface>
        {holdsPlace(place) && (
          <section className="rounded-2xl border border-border bg-surface p-4">
            <h2 className="font-display text-lg font-semibold">{t("activity:yourPlace")}</h2>
            <p className="mt-1 text-sm">{placeText}</p>
          </section>
        )}
        {placeError}
      </div>
    </article>
  );
}
