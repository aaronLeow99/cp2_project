import { describe, expect, it } from "vitest";
import {
  changedTeams,
  checked,
  confirmedTeams,
  isOutdated,
  keepUp,
  mostTeams,
  move,
  numberedLike,
  problemWith,
  sameTeams,
  withSuggestion,
  withoutTeam,
  type Arrangement,
  type HostTeams,
} from "./arrangement";

const person = (rsvp_id: string) => ({
  rsvp_id,
  display_name: rsvp_id.toUpperCase(),
  is_deleted: false,
  is_organiser: false,
});
/** "ab|cd" is a and b in team 1, c and d in team 2. */
const split = (teams: string) => teams.split("|").map((ids) => [...ids]);
const list = (teams: string | null, without = "", token = "t1", version = 1): HostTeams => ({
  version: teams === null ? 0 : version,
  confirmed_at: null,
  teams:
    teams === null
      ? null
      : split(teams).map((ids, index) => ({ team_no: index + 1, members: ids.map(person) })),
  without_team: [...without].map(person),
  roster_token: token,
  can_edit: true,
});
const made = (teams: string, rosterToken = "t1", version = 1): Arrangement => ({
  teams: split(teams),
  rosterToken,
  version,
});

describe("mostTeams", () => {
  it.each([
    [0, 0],
    [3, 0],
    [4, 2],
    [5, 2],
    [6, 3],
    [100, 50],
  ])("%i people make at most %i teams", (people, teams) => {
    expect(mostTeams(people)).toBe(teams);
  });
});

describe("keepUp", () => {
  it("keeps what the host made, takes out who left, and leaves new people without a team", () => {
    const work = { draft: made("ab|cd"), before: made("ac|bd") };
    const now = list(null, "abce", "t2");
    const kept = keepUp(work, now);
    expect(kept.draft?.teams).toEqual(split("ab|c"));
    expect(kept.before?.teams).toEqual(split("ac|b"));
    expect(withoutTeam(kept.draft!, now).map(({ rsvp_id }) => rsvp_id)).toEqual(["e"]);
    // The token is still the one these teams were made with.
    expect(kept.draft?.rosterToken).toBe("t1");
    // The same people again: nothing to do.
    expect(keepUp(kept, now)).toBe(kept);
  });

  it("forgets the host's teams once they are the confirmed ones, in any order", () => {
    expect(keepUp({ draft: made("ba|cd", "t1", 0) }, list("ab|dc")).draft).toBeUndefined();
    expect(keepUp({ draft: made("cd|ab") }, list("ab|cd")).draft).toBeDefined();
    // Everybody has left team 3 of the confirmed teams: two teams are a change.
    expect(keepUp({ draft: made("ab|cd") }, list("ab|cd|")).draft).toBeDefined();
  });

  it("knows that a suggestion repeated the confirmed teams until anything changes", () => {
    const now = list("ab|cd");
    const kept = keepUp(withSuggestion({}, confirmedTeams(now), made("ba|dc")), now);
    expect(kept.draft).toBeUndefined();
    expect(kept.again).toBeDefined();
    expect(keepUp(kept, now)).toBe(kept);
    for (const later of [list("ab|cd", "e", "t2"), list("ac|bd", "", "t1", 2)])
      expect(keepUp(kept, later).again).toBeUndefined();
  });
});

describe("withSuggestion", () => {
  const before = made("ac|bd");

  it("makes the teams before it the way back", () => {
    const work = { draft: made("ab|cd"), before };
    expect(withSuggestion(work, made("ab|cd"), made("ad|bc", "t2"))).toEqual({
      draft: made("ad|bc", "t2"),
      before: made("ab|cd"),
    });
    expect(withSuggestion({}, undefined, made("ab|cd"))).toEqual({ draft: made("ab|cd") });
  });

  it("changes nothing when it repeats the teams, except what the server said", () => {
    const work = { draft: made("ab|cd"), before };
    const now = withSuggestion(work, made("ab|cd"), made("ba|dc", "t2", 3));
    expect(now.draft).toEqual(made("ab|cd", "t2", 3));
    expect(now.before).toBe(before);
    expect(now.again).toEqual(now.draft);
  });

  it.each(["abe|cd", "ab|c", "ab|c|d"])("sees %s as other teams than ab|cd", (teams) => {
    expect(withSuggestion({}, made("ab|cd"), made(teams)).again).toBeUndefined();
  });
});

describe("isOutdated", () => {
  it("sees another token or another version, until the host has checked", () => {
    const draft = made("ab|cd");
    expect(isOutdated(draft, list("ac|bd"))).toBe(false);
    for (const now of [list("ac|bd", "", "t2"), list("ac|bd", "", "t1", 2)]) {
      expect(isOutdated(draft, now)).toBe(true);
      expect(checked(draft, now).teams).toBe(draft.teams);
      expect(isOutdated(checked(draft, now), now)).toBe(false);
    }
  });
});

describe("move", () => {
  it("puts one person in one team only (INV-14)", () => {
    expect(move(made("ab|cd"), "a", 1).teams).toEqual(split("b|cda"));
    expect(move(made("ab|cd"), "a", 0).teams).toEqual(split("ab|cd"));
    expect(move(made("ab|cd"), "e", 0).teams).toEqual(split("abe|cd"));
  });
});

describe("numberedLike", () => {
  it("gives a suggested team the number it has most people in common with", () => {
    const before = made("abc|def");
    const teams = numberedLike(split("defa|bc"), before);
    expect(teams).toEqual(split("bc|defa"));
    expect([...changedTeams(before, { ...before, teams })]).toEqual([["a", 0]]);
  });

  it("keeps every team when their number changes, and the order without earlier teams", () => {
    expect(numberedLike(split("ef|ab|cd"), made("abc|def"))).toEqual(split("ab|ef|cd"));
    expect(numberedLike(split("abcd|ef"), made("ab|ef|cd")).flat()).toHaveLength(6);
    expect(numberedLike(split("cd|ab"), undefined)).toEqual(split("cd|ab"));
  });
});

describe("changedTeams", () => {
  it("leaves out people who had no team before or have none now", () => {
    expect(changedTeams(made("ab|c"), made("a|bd")).size).toBe(1);
    expect(changedTeams(undefined, made("ab|cd")).size).toBe(0);
  });
});

describe("problemWith", () => {
  it.each([
    ["ab|cd", list(null, "abcd"), undefined],
    ["a|bcd", list(null, "abcd"), undefined],
    ["ab|cd", list(null, "abcd", "t2"), "outdated"],
    ["ab|c", list(null, "abc"), "tooFew"],
    ["ab|cd|e", list(null, "abcde"), "tooMany"],
    ["ab|cd", list(null, "abcde"), "place"],
    ["abcd|", list(null, "abcd"), "empty"],
  ])("%s", (teams, now, problem) => {
    expect(problemWith(made(teams, "t1", 0), now)).toBe(problem);
  });
});

describe("confirmedTeams", () => {
  it("is nothing before the first time, and has the version and token to send back", () => {
    expect(confirmedTeams(list(null, "abcd"))).toBeUndefined();
    const saved = confirmedTeams(list("ab|cd", "", "t9", 4))!;
    expect(saved).toEqual(made("ab|cd", "t9", 4));
    expect(sameTeams(saved, made("ba|dc"))).toBe(true);
  });
});
