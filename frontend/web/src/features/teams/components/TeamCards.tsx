import { matchLocale } from "@gatherx/i18n/metadata";
import { useId, type ReactNode } from "react";
import { Badge } from "../../../components/ui/badge";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import { isTied, type TeamList, type TeamPerson } from "../../../lib/schemas";
import { formatOrdinal } from "../../../lib/time";

export const TEAM_GRID = "grid items-start gap-4 sm:grid-cols-2";

/** The place of a team, by its index, in words. */
function usePlaceName() {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale(i18n.languages);
  return (places: readonly number[], team: number) => {
    const tied = isTied(places, team);
    if (tied && places.length === 2) return t("activity:teams.result.draw");
    return t(tied ? "activity:teams.result.shared" : "activity:teams.result.place", {
      place: formatOrdinal(places[team], locale),
    });
  };
}

/** One group of people with its name and size. Never a level or a strength of the whole team. */
export function TeamCard({
  title,
  people,
  place,
  children,
}: {
  title: string;
  people: number;
  /** What the result says about this team. */
  place?: string;
  children: ReactNode;
}) {
  const { t } = useAppTranslation();
  const heading = useId();
  return (
    <section
      aria-labelledby={heading}
      className="min-w-0 rounded-lg border border-border bg-surface"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-4 pb-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h3 id={heading} className="text-h3">
            {title}
          </h3>
          {place && <p className="text-body font-semibold">{place}</p>}
        </div>
        <p className="text-body text-text-muted">{t("activity:teams.people", { people })}</p>
      </div>
      {people ? (
        <ul aria-labelledby={heading} className="divide-y divide-border">
          {children}
        </ul>
      ) : (
        <p className="px-4 pb-4 text-body text-text-muted">{t("activity:teams.empty")}</p>
      )}
    </section>
  );
}

/** The confirmed teams to read, with their result and without anybody's level (INV-29). */
export function TeamCards({
  teams,
  places,
  isMe,
}: {
  teams: NonNullable<TeamList["teams"]>;
  places?: TeamList["places"];
  isMe?: (person: TeamPerson) => boolean;
}) {
  const { t } = useAppTranslation();
  const name = usePersonName();
  const placeName = usePlaceName();
  return (
    <div className={TEAM_GRID}>
      {teams.map(({ team_no, members }, team) => (
        <TeamCard
          key={team_no}
          title={t("activity:teams.team", { number: team_no })}
          people={members.length}
          place={places ? placeName(places, team) : undefined}
        >
          {members.map((person) => (
            <li
              key={person.rsvp_id}
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2"
            >
              <span className={cn("min-w-0 wrap-anywhere", isMe?.(person) && "font-semibold")}>
                {name(person.display_name, person.is_deleted)}
              </span>
              <span className="flex flex-wrap gap-2">
                {person.is_organiser && <Badge>{t("activity:manage.host")}</Badge>}
                {isMe?.(person) && <Badge>{t("activity:teams.you")}</Badge>}
              </span>
            </li>
          ))}
        </TeamCard>
      ))}
    </div>
  );
}
