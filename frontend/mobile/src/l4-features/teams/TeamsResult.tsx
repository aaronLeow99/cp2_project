// The result on the Teams tab (ADR 0030 decision 8), after the web's TeamsResult: who won, or with three teams and
// more a place for each. The host can enter, change and clear it until 24 hours after the end; from then on this
// only says that it is final. Nothing here says what a result is used for (INV-31).
import { formatDateTime, formatOrdinal } from "@gatherx/i18n/time";
import { useEffect, useRef } from "react";
import { type Text, useWindowDimensions, View } from "react-native";
import { useStore } from "zustand";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Card, Row } from "../../l1-controls";
import { moveReaderTo, Notice, type ReaderPage, Segmented, Select } from "../../l2-compositions";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { usePersonName } from "../../lib/person-name";
import { resultCloses, TWO_TEAM_RESULTS, twoTeamResult, type TeamList } from "../../lib/schemas";
import { notify } from "../../lib/toast-store";
import { RESULT_CLOSED, resultForm } from "./result-form";
import { pickPlaces, saveResult, type TeamsBench } from "./teams-bench";
import type { HostRequests } from "./teams-requests";

/** The least room for the people of a team. Without it their place goes below. */
const PEOPLE = 140;

type Props = {
  activity: Activity;
  list: TeamList;
  /** The confirmed teams of the list. */
  teams: NonNullable<TeamList["teams"]>;
  /** Whether the result can still be entered, changed or cleared. */
  open: boolean;
  /** Whether the teams are above this, which is then the end of the page. */
  last: boolean;
  now: number;
  bench: TeamsBench;
  save: HostRequests["result"];
  page: ReaderPage;
};

export function TeamsResult({ activity, list, teams, open, last, now, bench, save, page }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { space } = useTheme();
  const { fontScale } = useWindowDimensions();
  const personName = usePersonName();
  const state = useStore(bench);
  const { saved, places, hint, unsaved, settled, error } = resultForm(state, list);
  const heading = useRef<Text>(null);
  /** From a press on Clear until the result is gone. */
  const clearing = useRef(false);
  useEffect(() => {
    if (settled) bench.setState({ picked: undefined, failed: null });
  }, [bench, settled]);
  useEffect(() => {
    if (saved || !clearing.current) return;
    clearing.current = false;
    if (!last) return;
    // The teams above can be changed again and take more room, which would push this off the screen. Two frames:
    // in the first one Android would scroll before it puts them there.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => page.current?.scrollToEnd({ animated: false }));
    });
    return () => cancelAnimationFrame(frame);
  }, [saved, last, page]);

  const sending = state.running === "result";
  const busy = state.running !== null && !sending;
  const pick = (next: (number | null)[]) => pickPlaces(bench, list, next);
  async function send(next: number[] | null) {
    clearing.current = next === null;
    const done = await saveResult(bench, list, next, save);
    if (!done) clearing.current = false;
    if (done) notify("success", t(next ? "activity:teams.result.saved" : "activity:teams.result.cleared"));
    // The button that did this is off now, or gone.
    if (done || bench.getState().failed?.key === RESULT_CLOSED) moveReaderTo(heading, { page });
  }

  const notice = <Notice tone="error" message={error && (open || error === RESULT_CLOSED) ? t(error) : ""} />;
  const time = open ? "activity:teams.result.until" : saved ? "activity:teams.result.final" : "activity:teams.result.missed";
  return (
    <>
      <View style={{ gap: space.sm }}>
        <AppText ref={heading} variant="heading">{t("activity:teams.result.title")}</AppText>
        {!open && notice}
        <AppText variant="muted" accessibilityLiveRegion="polite">{t(time, { date: formatDateTime(resultCloses(activity.ends_at), locale) })}</AppText>
      </View>
      {open && (
        <Card>
          {teams.length === 2 ? (
            <Segmented
              label={t("activity:teams.result.who")}
              value={twoTeamResult(places) ?? ""}
              options={[
                { value: "first", label: t("activity:teams.result.won", { number: 1 }) },
                { value: "second", label: t("activity:teams.result.won", { number: 2 }) },
                { value: "draw", label: t("activity:teams.result.draw") },
              ]}
              onChange={(value) => pick([...TWO_TEAM_RESULTS[value]])}
            />
          ) : (
            <View style={{ gap: space.md }}>
              <View>
                <AppText variant="label">{t("activity:teams.result.places")}</AppText>
                <AppText variant="muted">{t("activity:teams.result.placesHint")}</AppText>
              </View>
              {teams.map(({ team_no, members }, team) => (
                <View key={team_no} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.md, rowGap: space.xs }}>
                  <View accessible style={{ flexGrow: 1, flexShrink: 0, flexBasis: PEOPLE * fontScale, maxWidth: "100%" }}>
                    <AppText variant="label">{t("activity:teams.team", { number: team_no })}</AppText>
                    <AppText variant="muted" numberOfLines={2}>
                      {members.map((person) => personName(person.display_name, person.is_deleted)).join(", ") || t("activity:teams.empty")}
                    </AppText>
                  </View>
                  <Select
                    label={t("activity:teams.team", { number: team_no })}
                    hideLabel
                    value={String(places[team] ?? "")}
                    placeholder={t("activity:create.choose")}
                    closeLabel={t("common:close")}
                    options={teams.map((_, index) => ({ value: String(index + 1), label: t("activity:teams.result.place", { place: formatOrdinal(index + 1, locale) }) }))}
                    onChange={(value) => pick(places.map((place, other) => (other === team ? Number(value) : place)))}
                  />
                </View>
              ))}
            </View>
          )}
          <AppText variant="muted">{t(hint)}</AppText>
          {notice}
          <Row>
            <Button
              variant="primary"
              label={t("activity:teams.result.save")}
              disabled={!unsaved || busy}
              pending={sending && state.asked !== null}
              onPress={() => unsaved && void send(unsaved)}
            />
            {saved && (
              <Button
                variant="outline"
                label={t("activity:teams.result.clear")}
                disabled={busy}
                pending={sending && state.asked === null}
                onPress={() => void send(null)}
              />
            )}
          </Row>
          {saved && now < Date.parse(activity.ends_at) && <AppText variant="muted">{t("activity:teams.result.locksTeams")}</AppText>}
        </Card>
      )}
    </>
  );
}
