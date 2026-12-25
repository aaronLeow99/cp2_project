import { isCategoryCode, matchLocale } from "@gatherx/i18n/metadata";
import {
  CalendarDays,
  CircleUserRound,
  MapPin,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { use, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useSeats } from "../../../components/common/ActivityCard";
import { useCardStars } from "../../../components/common/card-stars";
import { LEVELS } from "../../../components/common/level-visual";
import { LevelBadge } from "../../../components/common/LevelBadge";
import { OpenPanelContext, type OpenActivityPanel } from "../../../components/common/panel-link";
import { Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { DialogTitle } from "../../../components/ui/dialog";
import { Skeleton } from "../../../components/ui/skeleton";
import { canShare } from "../../../lib/activity-links";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { formatPrice } from "../../../lib/format";
import { hanLang } from "../../../lib/han";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import { formatDay } from "../../../lib/time";
import { attributionFrom } from "../../rsvp/attribution";
import { RsvpPanel } from "../../rsvp/components/RsvpPanel";
import { CopyLinkButton } from "../../share/components/CopyLinkButton";
import { timeSpan } from "../activity-facts";
import {
  useActivity,
  useActivityAreaNames,
  useCategories,
  useListedActivity,
  type Activity,
} from "../api";
import { useActivityBoundaries } from "../hooks/useActivityBoundaries";
import { viewerOf } from "../hooks/useViewerRole";
import { ActivityPanelSkeleton } from "./ActivityPanelSkeleton";

/**
 * An activity opened from a list (ui-spec 7.2, D-39): what someone needs to decide, one main action,
 * and the way to the full page. The list's own data shows at once; seats and the viewer's place wait
 * for the server. It never shows an address, also not to a member (INV-20): that is on the page.
 */
export function ActivityPanel() {
  const panel = use(OpenPanelContext);
  return panel && <PanelBody key={panel.slug} {...panel} />;
}

function PanelBody({ slug, state }: OpenActivityPanel) {
  const { t } = useAppTranslation();
  const detail = useActivity(slug);
  const listed = useListedActivity(slug);
  const activity = detail.data === undefined ? listed : detail.data;
  const [choosing, setChoosing] = useState(false);
  useActivityBoundaries(activity?.starts_at, activity?.ends_at);

  const failed = detail.isError && detail.data === undefined && (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
      <p role="alert">{t(errorKey(detail.error, "errors:activity.loadFailed"))}</p>
      <Button variant="outline" onClick={() => void detail.refetch()}>
        {t("common:retry")}
      </Button>
    </div>
  );
  if (activity === null)
    return (
      <div className="flex flex-col gap-3 p-6 pr-16 max-md:pt-10">
        <DialogTitle>{t("activity:notFound.title")}</DialogTitle>
        <p className="text-body text-text-muted">{t("activity:notFound.body")}</p>
      </div>
    );
  if (!activity)
    return (
      <>
        <DialogTitle className="sr-only">{t("home:card.panel")}</DialogTitle>
        {failed ? <div className="pt-14">{failed}</div> : <ActivityPanelSkeleton />}
      </>
    );
  return (
    <>
      {!choosing && <Summary activity={activity} fresh={detail.data !== undefined} state={state} />}
      {detail.data ? (
        <RsvpPanel
          place="panel"
          activity={detail.data}
          viewer={viewerOf(detail.data)}
          now={new Date()}
          attribution={attributionFrom(state)}
          asksLevel={detail.data.asks_level}
          onStep={setChoosing}
        />
      ) : (
        failed || (
          <Waiting className="shrink-0 border-t border-border px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <Skeleton className="h-10 w-32" />
              <Skeleton className="h-12 w-36 rounded-full md:h-11" />
            </div>
          </Waiting>
        )
      )}
    </>
  );
}

function Summary({
  activity,
  fresh,
  state,
}: {
  activity: Activity;
  /** Read from the server for this panel, not only taken from the list. */
  fresh: boolean;
  state: unknown;
}) {
  const { t, i18n } = useAppTranslation();
  const person = usePersonName();
  const locale = matchLocale([i18n.language]);
  const stars = useCardStars();
  const seats = useSeats(activity);
  const area = useActivityAreaNames().get(activity.venue.area_id);
  const category = useCategories().data?.find(({ id }) => id === activity.category_id);
  const price = formatPrice(activity.fee_minor_units, activity.currency);
  const page = `/a/${activity.public_slug}`;
  return (
    <>
      <div
        data-drag
        className={cn(
          "relative aspect-video max-h-[30dvh] w-full shrink-0 overflow-hidden border-b-2 border-(--level) bg-sky max-md:touch-none",
          LEVELS[activity.level].scope,
        )}
      >
        {stars && <stars.ActivityPlaceholder seed={activity.id} icon={category?.icon} />}
      </div>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-5">
        <div className="flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <LevelBadge level={activity.level} />
            {category && (
              <p className="text-label text-text-muted">
                {isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name}
              </p>
            )}
          </div>
          <DialogTitle lang={hanLang(activity.title)}>{activity.title}</DialogTitle>
        </div>
        <ul aria-label={t("activity:facts.label")} className="flex flex-col gap-2.5 text-body">
          <Fact icon={CalendarDays}>
            <time dateTime={activity.starts_at} className="tabular-nums">
              {`${formatDay(activity.starts_at, locale)} · ${timeSpan(activity.starts_at, activity.ends_at, locale)}`}
            </time>
          </Fact>
          {area && <Fact icon={MapPin}>{area}</Fact>}
          <Fact icon={Wallet}>
            {price ? t("activity:bar.perPerson", { price }) : t("activity:bar.free")}
          </Fact>
          <Fact icon={UsersRound}>
            {fresh ? (
              <span className="tabular-nums">{seats}</span>
            ) : (
              <Skeleton className="h-5 w-24" />
            )}
          </Fact>
          <Fact icon={CircleUserRound}>
            {activity.organiser_hidden
              ? t("activity:host.hidden")
              : t("activity:host.by", {
                  name: person(activity.organiser_name, activity.organiser_deleted),
                })}
          </Fact>
        </ul>
        {activity.description.trim() !== "" && (
          <p className="line-clamp-4 shrink-0 text-body break-words whitespace-pre-line">
            {activity.description}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {canShare(activity, new Date()) && <CopyLinkButton slug={activity.public_slug} />}
          <Button asChild variant="outline">
            <Link to={page} state={state}>
              {t("home:card.details")}
            </Link>
          </Button>
        </div>
      </div>
    </>
  );
}

function Fact({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Icon
        aria-hidden="true"
        className="mt-px size-5 shrink-0 text-text-muted"
        strokeWidth={1.75}
      />
      <div className="min-w-0 break-words">{children}</div>
    </li>
  );
}
