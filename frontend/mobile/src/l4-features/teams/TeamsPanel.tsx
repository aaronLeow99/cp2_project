// The Teams tab of the Manage page (T-W8.04, ADR 0030), after the web's TeamsPanel: suggest teams, move
// people by hand, confirm, and from the start on the result. What the host is making is on their bench
// (teams-bench.ts), not in here.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, type Text, useWindowDimensions, View } from "react-native";
import { useStore } from "zustand";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Card, Row, Skeleton } from "../../l1-controls";
import { ErrorState, moveReaderTo, Notice, RadioRows, type ReaderPage, Select, Sheet } from "../../l2-compositions";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { usePersonName } from "../../lib/person-name";
import {
  changedTeams,
  confirmedTeams,
  everyone,
  isHostTeams,
  isOutdated,
  keepUp,
  mostTeams,
  problemWith,
  withoutTeam,
  type HostTeams,
  type Problem,
  type TeamList,
  type TeamPerson,
} from "../../lib/schemas";
import { notify } from "../../lib/toast-store";
import { ListPanel } from "../manage/ListPanel";
import { passedSince, resultStage } from "./result-form";
import { TeamCard, TeamCards } from "./TeamCards";
import { bringBack, confirmTeams, markChecked, putInTeam, startByHand, suggestTeams, teamsBench, type TeamsBench } from "./teams-bench";
import { hostRequests, type HostRequests } from "./teams-requests";
import { TeamsResult } from "./TeamsResult";
import { teamsApi, useLevels, useTeams } from "./use-teams";

/** The least room for a name. Without it the button goes below: a group that may shrink is squeezed first. */
const NAME = 140;

const PROBLEMS: Record<Problem, TranslationKey> = {
  outdated: "activity:teams.problem.outdated",
  tooFew: "activity:teams.tooFew",
  tooMany: "activity:teams.problem.tooMany",
  place: "activity:teams.problem.place",
  empty: "activity:teams.problem.empty",
};

const say = (message: string) => AccessibilityInfo.announceForAccessibility(message);

type PanelProps = { activity: Activity; now: number; page: ReaderPage };

export function TeamsPanel(props: PanelProps) {
  const { activity, now } = props;
  const { t } = useAppTranslation();
  const { radius } = useTheme();
  const { data: list, dataUpdatedAt, isPending, isFetching, error, refetch } = useTeams(activity.id);
  const passed = list ? passedSince(activity, dataUpdatedAt, now) : 0;
  useEffect(() => {
    if (passed > 0) void refetch({ cancelRefetch: false });
  }, [passed, refetch]);
  if (isPending) return <Skeleton style={{ height: 160, borderRadius: radius.lg }} />;
  // An update that fails leaves the teams, and what the host is making, as they are.
  if (!list)
    return <ErrorState message={t(errorKey(error, "activity:teams.loadFailed"))} retryLabel={t("common:retry")} busy={isFetching} onRetry={() => void refetch()} />;
  return <TeamsView {...props} list={list} asking={passed > 0} />;
}

function TeamsView({ activity, now, page, list, asking }: PanelProps & { list: TeamList; asking: boolean }) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const [bench] = useState(() => teamsBench(activity.id));
  const [requests] = useState(() => hostRequests(client, teamsApi, activity.id));
  // As the editor sees it: a suggestion that only repeats the confirmed teams leaves nothing to confirm.
  const drafting = useStore(bench, ({ work }) => isHostTeams(list) && keepUp(work, list).draft !== undefined);
  const editor = list.can_edit && isHostTeams(list) && now < Date.parse(activity.ends_at) && (
    <TeamsEditor activity={activity} list={list} bench={bench} requests={requests} page={page} />
  );
  // First when there is nothing left to do with the teams. It stays where it is while the tab is open, also when
  // the activity ends just as the host enters the result.
  const [resultFirst] = useState(!editor);
  const stage = resultStage(activity, list, { now, asking, drafting: editor !== false && drafting });
  const result = stage && list.teams && (
    <TeamsResult activity={activity} list={list} teams={list.teams} open={stage === "open"} last={!resultFirst} now={now} bench={bench} save={requests.result} page={page} />
  );
  const confirmed = list.teams ? (
    <>
      <AppText variant="heading">{t("activity:teams.title")}</AppText>
      <TeamCards teams={list.teams} places={list.places} />
    </>
  ) : (
    <AppText variant="muted">{t("activity:teams.noTeams")}</AppText>
  );
  return (
    <>
      {resultFirst && result}
      {editor || confirmed}
      {!resultFirst && result}
    </>
  );
}

type EditorProps = { activity: Activity; list: HostTeams; bench: TeamsBench; requests: HostRequests; page: ReaderPage };

function TeamsEditor({ activity, list, bench, requests, page }: EditorProps) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const { fontScale } = useWindowDimensions();
  const personName = usePersonName();
  const nameOf = (person: TeamPerson) => personName(person.display_name, person.is_deleted);
  const levels = useLevels(activity.id, activity.asks_level);
  const { work, choice, running, failed } = useStore(bench);
  /** Whose team is being chosen. It stays while the sheet leaves. */
  const [asked, setAsked] = useState<{ person: TeamPerson; placed: boolean; open: boolean }>();
  /** Where a screen reader goes next: the button that was pressed is often gone. */
  const heading = useRef<Text>(null);
  const nextName = useRef<Text>(null);
  /** Nobody while a team is being chosen: closing the sheet without a choice leaves the reader where it was. */
  const [nextId, setNextId] = useState<string>();

  const kept = keepUp(work, list);
  // Who left stays out of these teams, also when they come back before the host does anything.
  useEffect(() => {
    if (kept !== work) bench.setState({ work: kept });
  }, [bench, kept, work]);

  const { draft, before, again } = kept;
  const made = draft ?? confirmedTeams(list);
  const people = everyone(list);
  const most = mostTeams(people.size);
  const count = Math.min(choice ?? made?.teams.length ?? 2, most);
  const unplaced = made ? withoutTeam(made, list) : [...people.values()];
  // While the host's own answer is on its way, the new version is most likely that answer.
  const confirming = running === "confirm";
  const outdated = draft !== undefined && !confirming && isOutdated(draft, list);
  const problem = draft && !confirming ? problemWith(draft, list) : undefined;
  const was = draft ? changedTeams(before, draft) : new Map<string, number>();
  const teamOf = (id: string) => made?.teams.findIndex((ids) => ids.includes(id)) ?? -1;

  async function suggest() {
    const changed = await suggestTeams(bench, list, count, requests.suggest);
    if (changed === "same") say(t("activity:teams.same"));
    else if (changed) say(t("activity:teams.changed", { people: changed }));
    else if (changed === 0) say(t("activity:teams.suggested", { teams: count }));
  }
  async function confirm() {
    if (!(await confirmTeams(bench, list, requests.confirm))) return;
    notify("success", t("activity:teams.confirmed"));
    moveReaderTo(heading, { page });
  }
  /** The buttons that do this go away, so a screen reader goes to the heading. */
  function changed(done: boolean, message: TranslationKey) {
    if (!done) return;
    say(t(message));
    moveReaderTo(heading, { page });
  }
  function put(person: TeamPerson, team: number) {
    setAsked((state) => state && { ...state, open: false });
    // Placing people one after the other: the next one without a team. Otherwise the same person.
    const at = unplaced.findIndex(({ rsvp_id }) => rsvp_id === person.rsvp_id);
    const next = at < 0 ? person : (unplaced[at + 1] ?? unplaced[at - 1] ?? person);
    if (team === teamOf(person.rsvp_id) || !putInTeam(bench, list, person.rsvp_id, team)) return;
    say(t("activity:teams.movedTo", { name: nameOf(person), number: team + 1 }));
    setNextId(next.rsvp_id);
  }

  const row = (person: TeamPerson, placed: boolean) => {
    const level = levels.data && activity.asks_level ? (levels.data[person.rsvp_id] ?? "notSet") : undefined;
    const from = was.get(person.rsvp_id);
    return (
      <ListPanel.Row key={person.rsvp_id}>
        <View style={{ flexGrow: 1, flexShrink: 0, flexBasis: NAME * fontScale, maxWidth: "100%" }}>
          <AppText ref={person.rsvp_id === nextId ? nextName : undefined}>{nameOf(person)}</AppText>
          {person.is_organiser && <AppText variant="muted">{t("activity:manage.host")}</AppText>}
          {level !== undefined && !person.is_organiser && <AppText variant="muted">{t("activity:manage.levelOf", { level: t(`common:levels.${level}`) })}</AppText>}
          {from !== undefined && <AppText variant="muted">{t("activity:teams.was", { number: from + 1 })}</AppText>}
        </View>
        {made && (
          <Button
            variant="outline"
            label={t(placed ? "activity:teams.move" : "activity:teams.place")}
            accessibilityLabel={t(placed ? "activity:teams.moveName" : "activity:teams.placeName", { name: nameOf(person) })}
            disabled={running !== null}
            onPress={() => {
              setNextId(undefined);
              setAsked({ person, placed, open: true });
            }}
          />
        )}
      </ListPanel.Row>
    );
  };

  return (
    <>
      <View style={{ gap: space.sm }}>
        <AppText ref={heading} variant="heading">{t("activity:teams.title")}</AppText>
        <AppText variant="muted">{t("activity:teams.intro")}</AppText>
      </View>
      {most > 0 ? (
        <>
          <Select
            label={t("activity:teams.count")}
            value={String(count)}
            placeholder={String(count)}
            closeLabel={t("common:close")}
            options={Array.from({ length: most - 1 }, (_, index) => String(index + 2)).map((value) => ({ value, label: value }))}
            onChange={(value) => bench.setState({ choice: Number(value) })}
          />
          <Row>
            <Button
              variant={made ? "outline" : "primary"}
              label={t(made ? "activity:teams.again" : "activity:teams.suggest")}
              pending={running === "suggest"}
              disabled={confirming || running === "result"}
              onPress={() => void suggest()}
            />
            <Button
              variant="outline"
              label={t("activity:teams.byHand")}
              disabled={running !== null}
              onPress={() => startByHand(bench, list, count) && say(t("activity:teams.emptied", { teams: count }))}
            />
          </Row>
        </>
      ) : (
        <AppText>{t("activity:teams.tooFew", { people: people.size })}</AppText>
      )}
      <Notice tone="error" message={failed?.action === "suggest" ? t(failed.key) : ""} />
      {again && (
        // It keeps its place while the next suggestion is on its way, so the teams do not jump.
        <AppText style={running === "suggest" && { opacity: 0 }}>{t("activity:teams.same")}</AppText>
      )}
      {levels.isError && !levels.data && <AppText variant="muted">{t("activity:teams.levelsFailed")}</AppText>}
      {outdated && (
        <View style={{ gap: space.md, alignItems: "flex-start" }}>
          <Notice message={t("activity:teams.outdated")} />
          <Button variant="outline" label={t("activity:teams.checked")} disabled={running !== null} onPress={() => changed(markChecked(bench, list), "activity:teams.checkedDone")} />
        </View>
      )}
      {draft && before && (
        <View style={{ gap: space.sm, alignItems: "flex-start" }}>
          {was.size > 0 && <AppText>{t("activity:teams.changed", { people: was.size })}</AppText>}
          <Button variant="outline" label={t("activity:teams.previous")} disabled={running !== null} onPress={() => changed(bringBack(bench, list), "activity:teams.back")} />
        </View>
      )}

      {unplaced.length > 0 && (
        <TeamCard title={t("activity:teams.none")} people={unplaced.length}>
          {unplaced.map((person) => row(person, false))}
        </TeamCard>
      )}
      {made?.teams.map((members, team) => (
        <TeamCard key={team} title={t("activity:teams.team", { number: team + 1 })} people={members.length}>
          {members.flatMap((id) => people.get(id) ?? []).map((person) => row(person, true))}
        </TeamCard>
      ))}

      {draft ? (
        <Card>
          <AppText>{t(problem ? PROBLEMS[problem] : "activity:teams.confirmHint", { people: people.size, teams: most })}</AppText>
          <Notice tone="error" message={failed?.action === "confirm" && !outdated ? t(failed.key) : ""} />
          <Button variant="primary" label={t("activity:teams.confirm")} disabled={problem !== undefined || running === "suggest"} pending={confirming} onPress={() => void confirm()} />
        </Card>
      ) : (
        made && <AppText variant="muted">{t("activity:teams.saved")}</AppText>
      )}
      {asked && made && (
        <Sheet
          visible={asked.open}
          title={t(asked.placed ? "activity:teams.moveName" : "activity:teams.placeName", { name: nameOf(asked.person) })}
          onClose={() => setAsked({ ...asked, open: false })}
          onClosed={() => moveReaderTo(nextName, { after: "sheet", page })}
          closeLabel={t("common:close")}
        >
          <RadioRows
            options={made.teams.map((members, team) => ({ value: String(team), label: t("activity:teams.option", { number: team + 1, people: members.length }) }))}
            value={String(teamOf(asked.person.rsvp_id))}
            onChange={(value) => put(asked.person, Number(value))}
          />
        </Sheet>
      )}
    </>
  );
}
