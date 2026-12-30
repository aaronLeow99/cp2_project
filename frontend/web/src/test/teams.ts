import { http, HttpResponse } from "msw";
import { server } from "./server";

/**
 * A backend that keeps teams by the rules of ADR 0030 and its addenda: the version, the roster
 * token (who has a seat and since when), the result and the errors. A test changes `world` and
 * tells the page.
 */
export function teamsServer(people: string[], { id = "act-1", host = true } = {}) {
  let seat = 0;
  const world = {
    /** Who has a confirmed seat, and since when. */
    seats: new Map(people.map((name) => [name, (seat += 1)])),
    organiser: people[0],
    deleted: new Set<string>(),
    saved: null as null | { version: number; teams: string[][]; seats: Map<string, number> },
    levels: {} as Record<string, string | null>,
    /** The next suggestion, or the error it answers with. */
    suggestion: [] as string[][],
    refuse: null as null | { status: number; code: string },
    /** The answers to a suggestion, a confirmation and a result wait for this. */
    answer: Promise.resolve(),
    /** The answers to reading the teams wait for this. */
    reading: Promise.resolve(),
    /** Runs when a suggestion has been made, before its answer arrives. */
    afterSuggestion: () => {},
    /** The next confirmation or result is stored and its answer lost. */
    loseAnswer: false,
    canEdit: true,
    /** The server's clock: from the start until 24 hours after the end. */
    resultOpen: false,
    places: null as null | number[],
    /** The answers have no fields about a result, as before the backend of #130. */
    withoutResult: false,
    results: [] as { version: number; places: number[] | null }[],
    denied: false,
    suggestions: [] as number[],
    confirms: [] as { version: number; roster_token: string; teams: string[][] }[],
    reads: 0,
    rosterReads: 0,
    join(name: string) {
      world.seats.set(name, (seat += 1));
    },
    leave(name: string) {
      world.seats.delete(name);
    },
    token: () => [...world.seats].map(([name, since]) => `${name}${since}`).join("-"),
    /** Another device confirms these teams. */
    save(teams: string[][]) {
      world.saved = {
        version: (world.saved?.version ?? 0) + 1,
        teams,
        seats: new Map(world.seats),
      };
    },
  };
  const person = (name: string) => ({
    rsvp_id: `r-${name}`,
    display_name: world.deleted.has(name) ? "Deleted user" : name,
    is_deleted: world.deleted.has(name),
    is_organiser: name === world.organiser,
  });
  const view = () => {
    const { saved, seats } = world;
    const here = (name: string) => seats.has(name) && seats.get(name) === saved?.seats.get(name);
    const teams = saved?.teams.map((names) => names.filter(here)) ?? null;
    return {
      version: saved?.version ?? 0,
      confirmed_at: saved ? "2026-12-26T04:00:00Z" : null,
      teams:
        teams?.map((names, index) => ({ team_no: index + 1, members: names.map(person) })) ?? null,
      without_team: host
        ? [...seats.keys()].filter((name) => !teams?.flat().includes(name)).map(person)
        : null,
      roster_token: host ? world.token() : null,
      can_edit: host && world.canEdit && !world.places,
      ...(!world.withoutResult && {
        places: world.places,
        can_set_result: host && world.resultOpen && !!saved,
      }),
    };
  };
  const refuse = (status: number, code: string) =>
    HttpResponse.json({ error: { code, message: code } }, { status });
  const root = `*/api/v1/activities/${id}/teams`;
  server.use(
    http.get(root, async () => {
      world.reads += 1;
      await world.reading;
      return world.denied ? refuse(403, "PERMISSION_DENIED") : HttpResponse.json(view());
    }),
    http.post(`${root}/suggestion`, async ({ request }) => {
      world.suggestions.push(((await request.json()) as { team_count: number }).team_count);
      await world.answer;
      if (world.refuse) return refuse(world.refuse.status, world.refuse.code);
      const answer = {
        teams: world.suggestion.map((names, index) => ({
          team_no: index + 1,
          members: names.map(person),
        })),
        roster_token: world.token(),
      };
      world.afterSuggestion();
      return HttpResponse.json(answer);
    }),
    http.put(root, async ({ request }) => {
      const sent = (await request.json()) as (typeof world.confirms)[number];
      world.confirms.push(sent);
      if (world.refuse) return refuse(world.refuse.status, world.refuse.code);
      const teams = sent.teams.map((ids) => ids.map((rsvp) => rsvp.replace("r-", "")));
      if (sent.roster_token !== world.token() || sent.version !== (world.saved?.version ?? 0))
        return refuse(409, "TEAMS_OUT_OF_DATE");
      if (teams.flat().sort().join() !== [...world.seats.keys()].sort().join())
        return refuse(409, "TEAMS_OUT_OF_DATE");
      world.save(teams);
      await world.answer;
      return world.loseAnswer ? HttpResponse.error() : HttpResponse.json(view());
    }),
    http.put(`${root}/result`, async ({ request }) => {
      const sent = (await request.json()) as (typeof world.results)[number];
      world.results.push(sent);
      await world.answer;
      if (world.refuse) return refuse(world.refuse.status, world.refuse.code);
      if (!world.resultOpen || !world.saved) return refuse(409, "TEAMS_RESULT_CLOSED");
      if (sent.version !== world.saved.version) return refuse(409, "TEAMS_OUT_OF_DATE");
      if (sent.places && sent.places.length !== world.saved.teams.length)
        return refuse(422, "VALIDATION_FAILED");
      world.places =
        sent.places &&
        sent.places.map((place) => 1 + sent.places!.filter((other) => other < place).length);
      return world.loseAnswer ? HttpResponse.error() : HttpResponse.json(view());
    }),
    http.get(`*/api/v1/activities/${id}/rsvps`, ({ request }) => {
      world.rosterReads += 1;
      const names = [...world.seats.keys()];
      const from = Number(new URL(request.url).searchParams.get("cursor") ?? 0);
      return HttpResponse.json({
        // Pages of three, so that somebody's level is on a later page.
        items: names.slice(from, from + 3).map((name) => ({
          id: `r-${name}`,
          activity_id: id,
          status: "confirmed",
          version: 1,
          is_organiser: name === world.organiser,
          is_deleted: world.deleted.has(name),
          display_name: name,
          level: world.levels[name] ?? null,
        })),
        next_cursor: from + 3 < names.length ? String(from + 3) : null,
      });
    }),
  );
  return world;
}
