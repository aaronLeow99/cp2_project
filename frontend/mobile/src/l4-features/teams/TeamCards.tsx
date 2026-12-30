// Teams as lists of people (ADR 0030), after the web's TeamCards. Never a level or a strength of a whole team.
import { formatOrdinal } from "@gatherx/i18n/time";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText } from "../../l1-controls";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { usePersonName } from "../../lib/person-name";
import type { TeamList, TeamPerson } from "../../lib/schemas";
import { ListPanel } from "../manage/ListPanel";
import { placeText } from "./result-form";

/** One group of people with its name and size, and what the result says about it. `children` are the rows. */
export function TeamCard({ title, people, place, children }: { title: string; people: number; place?: string; children: ReactNode }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  return (
    <ListPanel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }}>
        <AppText variant="card" accessibilityRole="header">{title}</AppText>
        {place !== undefined && <AppText variant="label" style={{ flexGrow: 1 }}>{place}</AppText>}
        <AppText variant="muted">{t("activity:teams.people", { people })}</AppText>
      </View>
      {people > 0 ? children : <AppText variant="muted" style={{ padding: space.lg }}>{t("activity:teams.empty")}</AppText>}
    </ListPanel>
  );
}

type CardsProps = { teams: NonNullable<TeamList["teams"]>; places?: TeamList["places"]; isMe?: (person: TeamPerson) => boolean };

/** The confirmed teams to read, with their result and without anybody's level (INV-29). */
export function TeamCards({ teams, places, isMe }: CardsProps) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { fonts, space } = useTheme();
  const name = usePersonName();
  return teams.map(({ team_no, members }, team) => (
    <TeamCard
      key={team_no}
      title={t("activity:teams.team", { number: team_no })}
      people={members.length}
      place={places ? t(placeText(places, team), { place: formatOrdinal(places[team], locale) }) : undefined}
    >
      {members.map((person) => {
        const me = isMe?.(person) === true;
        const about = [person.is_organiser && t("activity:manage.host"), me && t("activity:teams.you")].filter(Boolean).join(" · ");
        return (
          <View
            key={person.rsvp_id}
            accessible
            style={{ minHeight: 48, flexDirection: "row", flexWrap: "wrap", alignItems: "center", alignContent: "center", justifyContent: "space-between", columnGap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm }}
          >
            <AppText style={me && { fontFamily: fonts.semibold }}>{name(person.display_name, person.is_deleted)}</AppText>
            {about !== "" && <AppText variant="muted">{about}</AppText>}
          </View>
        );
      })}
    </TeamCard>
  ));
}
