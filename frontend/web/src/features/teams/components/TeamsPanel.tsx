import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { Select } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { notify } from "../../../components/ui/toast";
import { cn } from "../../../lib/cn";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import {
  changedTeams,
  checked,
  confirmedTeams,
  emptyTeams,
  everyone,
  isHostTeams,
  isOutdated,
  keepUp,
  mostTeams,
  move,
  numberedLike,
  problemWith,
  resultCloses,
  withSuggestion,
  withoutTeam,
  type HostTeams,
  type Problem,
  type TeamList,
  type TeamPerson,
  type TeamsWork,
} from "../../../lib/schemas";
import type { Activity } from "../../activities/api";
import { useActivityBoundaries } from "../../activities/hooks/useActivityBoundaries";
import { teamsError, useLevels, useTeams } from "../api";
import type { TeamsWorkbench } from "../hooks/useTeamsWork";
import { TEAM_GRID, TeamCard, TeamCards } from "./TeamCards";
import { TeamsResult } from "./TeamsResult";

interface PanelProps {
  account: string;
  activity: Activity;
  /** From `useTeamsWork` on the page, which keeps it while another tab is open. */
  bench: TeamsWorkbench;
}

/**
 * The Teams tab of the manage page (T-W8.04, ADR 0030): suggest, change by hand, confirm, and from
 * the start on the result.
 */
export function TeamsPanel(props: PanelProps) {
  const { account, activity } = props;
  const { t } = useAppTranslation();
  const teams = useTeams(account, activity.id);
  // The page itself renders again 24 hours after the end, when the time for a result is over.
  useActivityBoundaries(activity.starts_at, activity.ends_at);
  // An answer from before the start cannot say yet that a result can be entered: ask again. And
  // once more at the end, because the clock of the page may have been a little fast at the start.
  const now = new Date().getTime();
  const due = teams.data
    ? [activity.starts_at, activity.ends_at]
        .map((time) => Date.parse(time))
        .filter((time) => teams.dataUpdatedAt < time && time <= now).length
    : 0;
  const { refetch } = teams;
  useEffect(() => {
    if (due) void refetch({ cancelRefetch: false });
  }, [due, refetch]);
  if (teams.isPending)
    return (
      <Waiting>
        <SkeletonRows />
      </Waiting>
    );
  // An update that fails leaves the teams, and what the host is making, as they are.
  if (!teams.data)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert">{t(teams.error ? teamsError(teams.error) : "activity:teams.loadFailed")}</p>
        <Button variant="outline" onClick={() => void teams.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  return <TeamsView {...props} list={teams.data} early={due > 0} />;
}

function TeamsView({
  list,
  early,
  ...props
}: PanelProps & {
  list: TeamList;
  /** The answer is from before the start or the end, and a new one is on its way. */
  early: boolean;
}) {
  const { activity, bench } = props;
  const { t } = useAppTranslation();
  const now = new Date().getTime();
  const ended = now >= Date.parse(activity.ends_at);
  const editor = list.can_edit && isHostTeams(list) && !ended && (
    <TeamsEditor {...props} list={list} />
  );
  // First when there is nothing left to do with the teams. It stays where it is while the tab is
  // open, also when the activity ends just as the host enters the result.
  const [resultFirst] = useState(!editor);
  const open = !!list.can_set_result && now < resultCloses(activity.ends_at).getTime();
  // Not beside teams that are not confirmed: "Team 1 won" would be about other people.
  const result = list.teams && (open ? !editor || !bench.work.draft : ended && !early) && (
    <TeamsResult activity={activity} bench={bench} list={list} teams={list.teams} open={open} />
  );
  return (
    <div className="flex flex-col gap-8">
      {resultFirst && result}
      {editor ||
        (list.teams ? (
          <div className="flex flex-col gap-5">
            <h2 className="text-h2">{t("activity:teams.title")}</h2>
            <TeamCards teams={list.teams} places={list.places} />
          </div>
        ) : (
          <p>{t("activity:teams.noTeams")}</p>
        ))}
      {!resultFirst && result}
    </div>
  );
}

const PROBLEMS: Record<Problem, TranslationKey> = {
  outdated: "activity:teams.problem.outdated",
  tooFew: "activity:teams.tooFew",
  tooMany: "activity:teams.problem.tooMany",
  place: "activity:teams.problem.place",
  empty: "activity:teams.problem.empty",
};

function TeamsEditor({ account, activity, bench, list }: PanelProps & { list: HostTeams }) {
  const { t } = useAppTranslation();
  const name = usePersonName();
  const ids = useId();
  const levels = useLevels(account, activity.id, activity.asks_level);
  const { suggest, confirm, result, busy, work, onWork, choice, setChoice, said, setSaid } = bench;
  const heading = useRef<HTMLHeadingElement>(null);
  const menus = useRef(new Map<string, HTMLButtonElement>());

  const kept = keepUp(work, list);
  // Who left stays out of these teams, also when they come back before the host does anything.
  useEffect(() => {
    if (kept !== work) onWork(kept);
  }, [kept, work, onWork]);

  const { draft, before, again } = kept;
  const made = draft ?? confirmedTeams(list);
  const people = everyone(list);
  const most = mostTeams(people.size);
  const count = Math.min(choice ?? made?.teams.length ?? 2, most);
  const unplaced = made ? withoutTeam(made, list) : [...people.values()];
  // While the host's own answer is on its way, the new version is most likely that answer.
  const outdated = !!draft && !confirm.isPending && isOutdated(draft, list);
  const problem = draft && !confirm.isPending ? problemWith(draft, list) : undefined;
  const was = draft ? changedTeams(before, draft) : new Map<string, number>();

  function suggestTeams() {
    if (busy) return;
    confirm.reset();
    result.reset();
    // A screen reader reads what changes: the same message twice in a row would be silent.
    setSaid("");
    const { version } = list;
    suggest.mutate(count, {
      onSuccess: ({ teams, roster_token }) => {
        const next = {
          teams: numberedLike(
            teams.map(({ members }) => members.map(({ rsvp_id }) => rsvp_id)),
            made,
          ),
          rosterToken: roster_token,
          version,
        };
        const now = withSuggestion(kept, made, next);
        onWork(now);
        const changed = changedTeams(made, next).size;
        if (now.again) setSaid(t("activity:teams.same"));
        else if (changed) setSaid(t("activity:teams.changed", { people: changed }));
        else setSaid(t("activity:teams.suggested", { teams: teams.length }));
      },
    });
  }

  function startByHand() {
    if (busy) return;
    suggest.reset();
    confirm.reset();
    result.reset();
    onWork({ draft: emptyTeams(list, count), before: made });
    setSaid(t("activity:teams.emptied", { teams: count }));
  }

  /** The buttons that do this go away, so the focus goes to the heading. */
  function change(next: TeamsWork, message: TranslationKey) {
    flushSync(() => {
      onWork(next);
      setSaid(t(message));
    });
    heading.current?.focus();
  }

  function put(person: TeamPerson, team: number) {
    if (!made || busy) return;
    confirm.reset();
    result.reset();
    // Placing people one after the other: the next one without a team. Otherwise the same person.
    const at = unplaced.indexOf(person);
    const next = at < 0 ? person : (unplaced[at + 1] ?? unplaced[at - 1] ?? person);
    flushSync(() => {
      // The first change to confirmed teams: the way back is to what members see now.
      onWork({ draft: move(made, person.rsvp_id, team), before: draft ? before : made });
      setSaid(
        t("activity:teams.movedTo", {
          name: name(person.display_name, person.is_deleted),
          number: team + 1,
        }),
      );
    });
    menus.current.get(next.rsvp_id)?.focus();
  }

  function confirmTeams() {
    if (!draft || busy) return;
    suggest.reset();
    confirm.mutate(draft, {
      onSuccess: () => {
        notify("success", t("activity:teams.confirmed"));
        flushSync(() => onWork({}));
        heading.current?.focus();
      },
    });
  }

  const row = (person: TeamPerson, team?: number) => {
    const shown = name(person.display_name, person.is_deleted);
    const level = levels.data && activity.asks_level && (levels.data[person.rsvp_id] ?? "notSet");
    const from = was.get(person.rsvp_id);
    const about = [
      person.is_organiser
        ? t("activity:manage.host")
        : level && t("activity:manage.levelOf", { level: t(`common:levels.${level}`) }),
      from !== undefined && t("activity:teams.was", { number: from + 1 }),
    ].filter(Boolean);
    return (
      <li
        key={person.rsvp_id}
        className="flex min-h-16 items-center justify-between gap-3 px-4 py-2"
      >
        <div className="min-w-0">
          <p className="font-medium wrap-anywhere">{shown}</p>
          {about.map((line) => (
            <p key={String(line)} className="text-body text-text-muted">
              {line}
            </p>
          ))}
        </div>
        {made && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="h-11"
                aria-label={t(
                  team === undefined ? "activity:teams.placeName" : "activity:teams.moveName",
                  { name: shown },
                )}
                ref={(button) => {
                  if (button) menus.current.set(person.rsvp_id, button);
                  return () => {
                    // In its new team the person has another button, which may be there already.
                    if (menus.current.get(person.rsvp_id) === button)
                      menus.current.delete(person.rsvp_id);
                  };
                }}
              >
                {t(team === undefined ? "activity:teams.place" : "activity:teams.move")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
            >
              <DropdownMenuRadioGroup
                value={team === undefined ? "" : String(team)}
                onValueChange={(value) => put(person, Number(value))}
              >
                {made.teams.map((members, index) => (
                  <DropdownMenuRadioItem key={index} value={String(index)}>
                    {t("activity:teams.option", { number: index + 1, people: members.length })}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          className="text-h2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          {t("activity:teams.title")}
        </h2>
        <p className="text-body text-text-muted">{t("activity:teams.intro")}</p>
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>

      {most ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-full flex-col gap-2 sm:w-40">
            <Label htmlFor={`${ids}-count`}>{t("activity:teams.count")}</Label>
            <Select
              id={`${ids}-count`}
              value={count}
              onChange={(event) => setChoice(Number(event.target.value))}
            >
              {Array.from({ length: most - 1 }, (_, index) => index + 2).map((number) => (
                <option key={number}>{number}</option>
              ))}
            </Select>
          </div>
          <Button
            variant={made ? "outline" : "primary"}
            aria-busy={suggest.isPending || undefined}
            onClick={suggestTeams}
          >
            {t(made ? "activity:teams.again" : "activity:teams.suggest")}
          </Button>
          <Button variant="outline" onClick={startByHand}>
            {t("activity:teams.byHand")}
          </Button>
        </div>
      ) : (
        <p>{t("activity:teams.tooFew", { people: people.size })}</p>
      )}
      {suggest.error && (
        <p role="alert" className="text-body text-danger">
          {t(teamsError(suggest.error))}
        </p>
      )}
      {again && !suggest.error && (
        // It keeps its place while the next suggestion is on its way, so the teams do not jump.
        <p className={cn("text-body", suggest.isPending && "invisible")}>
          {t("activity:teams.same")}
        </p>
      )}
      {levels.isError && !levels.data && (
        <p className="text-body text-text-muted">{t("activity:teams.levelsFailed")}</p>
      )}

      {outdated && (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface-muted p-4"
        >
          <p className="text-body">{t("activity:teams.outdated")}</p>
          <Button
            variant="outline"
            onClick={() => {
              confirm.reset();
              change({ ...kept, draft: checked(draft, list) }, "activity:teams.checkedDone");
            }}
          >
            {t("activity:teams.checked")}
          </Button>
        </div>
      )}
      {draft && before && (
        <div className="flex flex-wrap items-center gap-3">
          {was.size > 0 && (
            <p className="text-body">{t("activity:teams.changed", { people: was.size })}</p>
          )}
          <Button
            variant="outline"
            onClick={() => {
              if (!busy) change({ draft: before }, "activity:teams.back");
            }}
          >
            {t("activity:teams.previous")}
          </Button>
        </div>
      )}

      {unplaced.length > 0 && (
        <TeamCard title={t("activity:teams.none")} people={unplaced.length}>
          {unplaced.map((person) => row(person))}
        </TeamCard>
      )}
      {made && (
        <div className={TEAM_GRID}>
          {made.teams.map((members, team) => (
            <TeamCard
              key={team}
              title={t("activity:teams.team", { number: team + 1 })}
              people={members.length}
            >
              {members.map((id) => row(people.get(id)!, team))}
            </TeamCard>
          ))}
        </div>
      )}

      {draft ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-4">
          <p className="text-body text-text-muted">{t("activity:teams.unsaved")}</p>
          <p id={`${ids}-confirm`} className="text-body">
            {t(problem ? PROBLEMS[problem] : "activity:teams.confirmHint", {
              people: people.size,
              teams: most,
            })}
          </p>
          {confirm.error && !outdated && (
            <p role="alert" className="text-body text-danger">
              {t(teamsError(confirm.error))}
            </p>
          )}
          <Button
            disabled={!!problem}
            aria-busy={confirm.isPending || undefined}
            aria-describedby={`${ids}-confirm`}
            onClick={confirmTeams}
          >
            {t("activity:teams.confirm")}
          </Button>
        </div>
      ) : (
        made && <p className="text-body text-text-muted">{t("activity:teams.saved")}</p>
      )}
    </div>
  );
}
