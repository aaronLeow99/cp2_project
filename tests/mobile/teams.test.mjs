// The host's teams (A1.17) and their result (A1.18), ADR 0030: the requests and what each refusal says, what is
// kept while the host is on another page, and until when the result can change. The rules about teams and places
// themselves are tested in frontend/shared/schemas/src (arrangement.test.ts and team-result.test.ts).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beforeEach, test } from "node:test";

import { createApiClient } from "../../frontend/shared/api-client/src/index.ts";
import { passedSince, placeText, RESULT_CLOSED, resultForm, resultStage } from "../../frontend/mobile/src/l4-features/teams/result-form.ts";
import { createTeamsApi } from "../../frontend/mobile/src/l4-features/teams/teams-api.ts";
import { bringBack, clearTeamsBenches, confirmTeams, markChecked, pickPlaces, putInTeam, saveResult, startByHand, suggestTeams, teamsBench } from "../../frontend/mobile/src/l4-features/teams/teams-bench.ts";
import { hostRequests, teamsKey } from "../../frontend/mobile/src/l4-features/teams/teams-requests.ts";
import { AppError, NetworkError } from "../../frontend/mobile/src/lib/errors.ts";
import { keepUp } from "../../frontend/mobile/src/lib/schemas.ts";

const { QueryClient, QueryObserver } = createRequire(new URL("../../frontend/mobile/package.json", import.meta.url))("@tanstack/react-query");

const person = (id) => ({ rsvp_id: id, display_name: id.toUpperCase(), is_deleted: false, is_organiser: id === "a" });
const team = (ids, index) => ({ team_no: index + 1, members: ids.map(person) });
/** What the server tells the host: confirmed `teams` or null, and who has none. */
const answer = (teams, without, { version = 0, token = "t1", ...over } = {}) => ({
  version,
  teams: teams && teams.map(team),
  without_team: without.map(person),
  roster_token: token,
  can_edit: true,
  can_set_result: false,
  places: null,
  ...over,
});
const NEW = answer(null, ["a", "b", "c", "d"]);
const suggestion = (teams, roster_token = "t1") => ({ teams: teams.map(team), roster_token });
const teamsOf = (bench) => bench.getState().work.draft?.teams;

/** A request that is answered when the test says so. */
function later() {
  let resolve, reject;
  const promise = new Promise((yes, no) => ([resolve, reject] = [yes, no]));
  return { promise, resolve, reject };
}

beforeEach(clearTeamsBenches);

// ---- What is kept

test("a suggestion that arrives after the host has left the page is there when they come back", async () => {
  const reply = later();
  // The page asks and goes away: it keeps nothing, and nobody waits for the result.
  void suggestTeams(teamsBench("game"), NEW, 2, () => reply.promise);
  assert.equal(teamsBench("game").getState().running, "suggest");
  reply.resolve(suggestion([["a", "c"], ["b", "d"]]));
  await reply.promise;
  await new Promise(setImmediate);
  // The page that opens now asks for the same activity again.
  const back = teamsBench("game");
  assert.deepEqual(teamsOf(back), [["a", "c"], ["b", "d"]]);
  assert.deepEqual([back.getState().running, back.getState().failed], [null, null]);
});

test("coming back before the suggestion arrives shows that it is still on its way, and does not ask twice", async () => {
  const reply = later();
  let asked = 0;
  const ask = () => (asked++, reply.promise);
  const first = suggestTeams(teamsBench("game"), NEW, 2, ask);
  assert.equal(teamsBench("game").getState().running, "suggest");
  assert.equal(await suggestTeams(teamsBench("game"), NEW, 3, ask), undefined);
  assert.equal(await confirmTeams(teamsBench("game"), NEW, ask), false);
  reply.resolve(suggestion([["a", "b"], ["c", "d"]]));
  await first;
  assert.equal(asked, 1);
  assert.deepEqual(teamsOf(teamsBench("game")), [["a", "b"], ["c", "d"]]);
});

test("a refusal that arrives after the host has left is still told, until the next try", async () => {
  await suggestTeams(teamsBench("game"), NEW, 2, async () => { throw new AppError("activity:teams.errors.unavailable"); });
  assert.deepEqual(teamsBench("game").getState().failed, { action: "suggest", key: "activity:teams.errors.unavailable" });
  assert.equal(teamsBench("game").getState().running, null);
  await suggestTeams(teamsBench("game"), NEW, 2, async () => suggestion([["a", "b"], ["c", "d"]]));
  assert.equal(teamsBench("game").getState().failed, null);
});

test("a failed suggestion or confirmation leaves the teams the host made", async () => {
  const bench = teamsBench("game");
  startByHand(bench, NEW, 2);
  for (const id of ["a", "b"]) putInTeam(bench, NEW, id, 0);
  for (const id of ["c", "d"]) putInTeam(bench, NEW, id, 1);
  const lost = async () => { throw new NetworkError(); };
  assert.equal(await suggestTeams(bench, NEW, 2, lost), undefined);
  assert.equal(await confirmTeams(bench, NEW, lost), false);
  assert.deepEqual(teamsOf(bench), [["a", "b"], ["c", "d"]]);
  assert.equal(bench.getState().failed.action, "confirm");
});

test("teams made by hand and the picked number are kept too, each activity its own", () => {
  startByHand(teamsBench("game"), NEW, 2);
  putInTeam(teamsBench("game"), NEW, "b", 1);
  teamsBench("game").setState({ choice: 3 });
  assert.deepEqual(teamsOf(teamsBench("game")), [[], ["b"]]);
  assert.equal(teamsBench("game").getState().choice, 3);
  assert.deepEqual(teamsBench("other").getState().work, {});
});

test("teams that are confirmed while the host is away are not shown as unconfirmed later", async () => {
  await suggestTeams(teamsBench("game"), NEW, 2, async () => suggestion([["a", "b"], ["c", "d"]]));
  let sent;
  const done = confirmTeams(teamsBench("game"), NEW, async (made) => { sent = made; });
  assert.equal(teamsBench("game").getState().running, "confirm");
  assert.equal(await done, true);
  assert.deepEqual(sent, { teams: [["a", "b"], ["c", "d"]], rosterToken: "t1", version: 0 });
  assert.deepEqual(teamsBench("game").getState().work, {});
});

test("after signing out nothing of the host's teams is left, also when an answer comes later", async () => {
  const reply = later();
  const old = suggestTeams(teamsBench("game"), NEW, 2, () => reply.promise);
  clearTeamsBenches();
  const next = teamsBench("game");
  reply.resolve(suggestion([["a", "b"], ["c", "d"]]));
  await old;
  assert.equal(teamsBench("game"), next);
  assert.deepEqual(next.getState(), { work: {}, choice: undefined, picked: undefined, asked: null, running: null, failed: null });
});

// ---- Changes by the host

test("shuffling again tells how many changed teams, and there is a way back", async () => {
  const bench = teamsBench("game");
  const ask = (teams) => async () => suggestion(teams);
  assert.equal(await suggestTeams(bench, NEW, 2, ask([["a", "b"], ["c", "d"]])), 0);
  // b and d change places. The numbers of a suggestion are random.
  assert.equal(await suggestTeams(bench, NEW, 2, ask([["c", "b"], ["a", "d"]])), 2);
  assert.equal(bringBack(bench, NEW), true);
  assert.deepEqual(teamsOf(bench), [["a", "b"], ["c", "d"]]);
  assert.equal(bringBack(bench, NEW), false);
});

test("a suggestion that repeats the host's teams is told, and everything else stays as it was", async () => {
  const bench = teamsBench("game");
  const ask = (teams, token) => async () => suggestion(teams, token);
  await suggestTeams(bench, NEW, 2, ask([["a", "c"], ["b", "d"]]));
  await suggestTeams(bench, NEW, 2, ask([["a", "b"], ["c", "d"]]));
  assert.equal(bench.getState().work.again, undefined);
  // The same people together, in another order and with the numbers swapped.
  assert.equal(await suggestTeams(bench, NEW, 2, ask([["d", "c"], ["b", "a"]])), "same");
  const { draft, before, again } = bench.getState().work;
  assert.deepEqual([draft.teams, before.teams], [[["a", "b"], ["c", "d"]], [["a", "c"], ["b", "d"]]]);
  assert.ok(again);
  // Its line keeps its place until the next answer is there.
  const reply = later();
  const next = suggestTeams(bench, NEW, 2, () => reply.promise);
  assert.equal(bench.getState().work.again, again);
  reply.resolve(suggestion([["a", "d"], ["b", "c"]]));
  assert.equal(await next, 2);
  assert.equal(bench.getState().work.again, undefined);
  assert.deepEqual(bench.getState().work.before.teams, [["a", "b"], ["c", "d"]]);
});

test("when the confirmed teams come out again there is nothing to confirm", async () => {
  const saved = answer([["a", "b"], ["c", "d"]], [], { version: 1 });
  const bench = teamsBench("game");
  assert.equal(await suggestTeams(bench, saved, 2, async () => suggestion([["d", "c"], ["a", "b"]])), "same");
  const kept = keepUp(bench.getState().work, saved);
  assert.deepEqual([kept.draft, kept.before, kept.again !== undefined], [undefined, undefined, true]);
  assert.equal(await confirmTeams(bench, saved, async () => assert.fail("nothing to confirm")), false);
});

test("the page stops saying that the teams are the same when anything else happens", async () => {
  const lost = async () => { throw new NetworkError(); };
  const steps = {
    "a move by hand": (bench) => putInTeam(bench, NEW, "a", 1),
    "empty teams": (bench) => startByHand(bench, NEW, 2),
    "the teams before": (bench) => bringBack(bench, NEW),
    "a confirmation": (bench) => confirmTeams(bench, NEW, async () => {}),
    "a suggestion that fails": (bench) => suggestTeams(bench, NEW, 2, lost),
  };
  for (const [what, step] of Object.entries(steps)) {
    const bench = teamsBench(what);
    for (const teams of [[["a", "c"], ["b", "d"]], [["a", "b"], ["c", "d"]], [["a", "b"], ["c", "d"]]]) await suggestTeams(bench, NEW, 2, async () => suggestion(teams));
    // Teams that could not be confirmed are still the same ones.
    await confirmTeams(bench, NEW, lost);
    assert.ok(bench.getState().work.again, what);
    await step(bench);
    assert.equal(bench.getState().work.again, undefined, what);
  }
  // The failed one leaves the teams and the way back.
  const { draft, before } = teamsBench("a suggestion that fails").getState().work;
  assert.deepEqual([draft.teams, before.teams], [[["a", "b"], ["c", "d"]], [["a", "c"], ["b", "d"]]]);
});

test("nothing is changed by hand while a request is on its way", async () => {
  const bench = teamsBench("game");
  await suggestTeams(bench, NEW, 2, async () => suggestion([["a", "b"], ["c", "d"]]));
  const reply = later();
  const again = suggestTeams(bench, NEW, 2, () => reply.promise);
  assert.deepEqual([putInTeam(bench, NEW, "a", 1), startByHand(bench, NEW, 2), bringBack(bench, NEW), markChecked(bench, NEW)], [false, false, false, false]);
  assert.deepEqual(teamsOf(bench), [["a", "b"], ["c", "d"]]);
  reply.resolve(suggestion([["a", "c"], ["b", "d"]]));
  await again;
  assert.equal(putInTeam(bench, NEW, "a", 1), true);
});

test("the way back from confirmed teams is to what members see, however many people were moved", () => {
  const saved = answer([["a", "b"], ["c", "d"]], [], { version: 1 });
  const bench = teamsBench("game");
  putInTeam(bench, saved, "a", 1);
  putInTeam(bench, saved, "c", 0);
  assert.deepEqual(teamsOf(bench), [["b", "c"], ["d", "a"]]);
  assert.deepEqual(bench.getState().work.before.teams, [["a", "b"], ["c", "d"]]);
});

test("when somebody joins, the host's teams stay and go out only after a look", async () => {
  const bench = teamsBench("game");
  await suggestTeams(bench, NEW, 2, async () => suggestion([["a", "b"], ["c", "d"]]));
  const joined = answer(null, ["a", "b", "c", "d", "e"], { token: "t2" });
  putInTeam(bench, joined, "e", 0);
  assert.deepEqual(teamsOf(bench), [["a", "b", "e"], ["c", "d"]]);
  // Still the old token, so the server would refuse teams the host has not looked at.
  assert.equal(bench.getState().work.draft.rosterToken, "t1");
  assert.equal(markChecked(bench, joined), true);
  let sent;
  await confirmTeams(bench, joined, async (made) => { sent = made; });
  assert.deepEqual([sent.rosterToken, sent.teams], ["t2", [["a", "b", "e"], ["c", "d"]]]);
});

// ---- The result

/** Two confirmed teams of an activity that has started, as the host gets them. */
const TWO = [["a", "b"], ["c", "d"]];
const THREE = [["a", "b"], ["c", "d"], ["e", "f"]];
const playing = (teams = TWO, over = {}) => answer(teams, [], { version: 1, can_edit: false, can_set_result: true, ...over });
const formOf = (list, bench = teamsBench("game")) => resultForm(bench.getState(), list);

test("places that are picked and not saved are there when the host comes back to the page", () => {
  const list = playing(THREE);
  assert.deepEqual(formOf(list).places, [null, null, null]);
  pickPlaces(teamsBench("game"), list, [2, null, null]);
  // The page that opens now asks for the same activity again.
  const back = formOf(list, teamsBench("game"));
  assert.deepEqual([back.places, back.unsaved, back.hint], [[2, null, null], undefined, "activity:teams.result.choosePlaces"]);
  assert.deepEqual(formOf(list, teamsBench("other")).places, [null, null, null]);
});

test("only a place for every team, and another result than the saved one, can be saved", () => {
  const bench = teamsBench("game");
  const list = playing();
  assert.deepEqual([formOf(list).unsaved, formOf(list).hint], [undefined, "activity:teams.result.chooseWinner"]);
  pickPlaces(bench, list, [2, 1]);
  assert.deepEqual([formOf(list).unsaved, formOf(list).hint], [[2, 1], "activity:teams.result.saveHint"]);
  // The same order in other numbers is the same result, and then nothing of the choice is left.
  const saved = playing(THREE, { places: [1, 1, 3] });
  pickPlaces(bench, saved, [1, 1, 2]);
  assert.deepEqual([formOf(saved).unsaved, formOf(saved).settled, formOf(saved).hint], [undefined, true, "activity:teams.result.shown"]);
  pickPlaces(bench, saved, [1, 2, 3]);
  assert.deepEqual([formOf(saved).unsaved, formOf(saved).settled], [[1, 2, 3], false]);
});

test("a save that ends while the host is elsewhere is done, and nothing else runs meanwhile", async () => {
  const reply = later();
  const list = playing();
  const sent = [];
  pickPlaces(teamsBench("game"), list, [1, 2]);
  const done = saveResult(teamsBench("game"), list, [1, 2], (...args) => (sent.push(args), reply.promise));
  const { running, asked } = teamsBench("game").getState();
  assert.deepEqual([running, asked], ["result", [1, 2]]);
  pickPlaces(teamsBench("game"), list, [1, 1]);
  assert.equal(await saveResult(teamsBench("game"), list, null, async () => assert.fail("a second request")), false);
  assert.deepEqual([formOf(list).places, teamsBench("game").getState().asked], [[1, 2], [1, 2]]);
  reply.resolve();
  assert.equal(await done, true);
  assert.deepEqual(sent, [[1, [1, 2]]]);
  assert.deepEqual([teamsBench("game").getState().picked, teamsBench("game").getState().running], [undefined, null]);
});

test("clearing asks for no result and forgets what was picked", async () => {
  const saved = playing(TWO, { places: [1, 2] });
  const sent = [];
  pickPlaces(teamsBench("game"), saved, [1, 1]);
  assert.equal(await saveResult(teamsBench("game"), saved, null, async (...args) => sent.push(args)), true);
  assert.deepEqual(sent, [[1, null]]);
  assert.deepEqual(formOf(playing()).places, [null, null]);
});

test("a failed save keeps the choice and says why, until the next choice", async () => {
  const bench = teamsBench("game");
  const list = playing();
  pickPlaces(bench, list, [1, 2]);
  assert.equal(await saveResult(bench, list, [1, 2], async () => { throw new NetworkError(); }), false);
  assert.deepEqual([formOf(list).unsaved, formOf(list).error], [[1, 2], "errors:network.unreachable"]);
  // The answer got lost, but the teams that are read next have the result: nothing failed.
  const arrived = formOf(playing(TWO, { places: [1, 2] }));
  assert.deepEqual([arrived.error, arrived.settled], [undefined, true]);
  pickPlaces(bench, list, [2, 1]);
  assert.equal(formOf(list).error, undefined);
});

test("what was picked for other teams says nothing about these", async () => {
  const bench = teamsBench("game");
  const list = playing();
  pickPlaces(bench, list, [1, 2]);
  await saveResult(bench, list, [1, 2], async () => { throw new AppError("activity:teams.errors.resultOutOfDate"); });
  const changed = playing([["c", "d"], ["a", "b"]], { version: 2 });
  assert.deepEqual([formOf(changed).places, formOf(changed).unsaved, formOf(changed).settled], [[null, null], undefined, false]);
  assert.equal(formOf(changed).error, "activity:teams.errors.resultOutOfDate");
});

test("a failed suggestion is not told as a problem with the result", async () => {
  const bench = teamsBench("game");
  await saveResult(bench, playing(), [1, 2], async () => { throw new NetworkError(); });
  await suggestTeams(bench, playing(), 2, async () => { throw new AppError("activity:teams.errors.unavailable"); });
  assert.equal(formOf(playing()).error, undefined);
});

const GAME = { starts_at: "2026-12-27T12:00:00Z", ends_at: "2026-12-27T14:00:00Z" };
const at = (time) => Date.parse(`2026-12-${time}:00Z`);
const stageAt = (time, list, over = {}) => resultStage(GAME, list, { now: at(time), asking: false, drafting: false, ...over });

test("the result can change until 24 hours after the end, and only while the server says so", () => {
  assert.equal(stageAt("27T12:00", playing()), "open");
  assert.equal(stageAt("28T13:59", playing()), "open");
  assert.equal(stageAt("28T14:00", playing()), "over");
  // The phone's clock is slow: the server knows that the time is over.
  assert.equal(stageAt("28T13:59", playing(TWO, { can_set_result: false })), "over");
  assert.equal(stageAt("27T13:00", playing(TWO, { can_set_result: false })), undefined);
});

test("there is no result beside teams that are not confirmed", () => {
  assert.equal(stageAt("27T13:00", playing(), { drafting: true }), undefined);
  assert.equal(stageAt("27T13:00", answer(null, ["a", "b", "c", "d"], { can_set_result: false })), undefined);
  assert.equal(stageAt("28T20:00", answer(null, ["a", "b", "c", "d"], { can_set_result: false })), undefined);
});

test("the server is asked again at the start and at the end, and until then nothing is called final", () => {
  assert.equal(passedSince(GAME, at("27T11:00"), at("27T11:59")), 0);
  assert.equal(passedSince(GAME, at("27T11:00"), at("27T12:00")), 1);
  // The phone's clock was fast at the start, so the answer still said no: the end asks once more.
  assert.equal(passedSince(GAME, at("27T12:00"), at("27T13:59")), 0);
  assert.equal(passedSince(GAME, at("27T12:00"), at("27T14:00")), 1);
  assert.equal(passedSince(GAME, at("27T11:00"), at("27T20:00")), 2);
  assert.equal(stageAt("27T14:00", playing(TWO, { can_set_result: false }), { asking: true }), undefined);
});

test("members read the place of each team, a shared one, or a draw of two teams", () => {
  const said = (places) => places.map((_, index) => placeText(places, index).split(".").at(-1));
  assert.deepEqual(said([2, 1]), ["place", "place"]);
  assert.deepEqual(said([1, 1]), ["draw", "draw"]);
  assert.deepEqual(said([1, 1, 3]), ["shared", "shared", "place"]);
});

// ---- The requests

/** Runs `work` with a server that gives these answers one after the other; gives back what was sent. */
async function serving(answers, work) {
  const original = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const { pathname, search } = new URL(request.url);
    const text = await request.text();
    sent.push({ method: request.method, path: pathname + search, ...(text && { body: JSON.parse(text) }) });
    const [status, body] = answers.shift();
    if (status === 0) throw new TypeError("Network request failed");
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  try {
    // The client keeps the fetch it is created with.
    const api = createApiClient("http://api.test");
    await work(createTeamsApi(api, (operation, signal) => operation({ headers: { Authorization: "Bearer token" }, signal })));
    return sent;
  } finally {
    globalThis.fetch = original;
  }
}
const refusal = (code) => ({ error: { code, message: "x" } });
const ROOT = "/api/v1/activities/game/teams";

test("who may not see the teams gets none, and any other failure can be tried again", async () => {
  for (const status of [403, 404]) await serving([[status, refusal("X")]], async (api) => assert.equal(await api.read("game"), null));
  await serving([[503, refusal("X")]], (api) => assert.rejects(api.read("game"), { key: "activity:teams.loadFailed" }));
});

test("a suggestion and the confirmed teams are sent as the API wants them", async () => {
  const sent = await serving([[200, suggestion([["a", "b"], ["c", "d"]])], [200, NEW]], async (api) => {
    await api.suggest("game", 2);
    await api.confirm("game", { teams: [["a", "b"], ["c", "d"]], rosterToken: "t1", version: 3 });
  });
  assert.deepEqual(sent, [
    { method: "POST", path: `${ROOT}/suggestion`, body: { team_count: 2 } },
    { method: "PUT", path: ROOT, body: { version: 3, roster_token: "t1", teams: [["a", "b"], ["c", "d"]] } },
  ]);
});

test("each refusal says why", async () => {
  for (const [status, code, key] of [
    [409, "TEAMS_OUT_OF_DATE", "activity:teams.errors.outOfDate"],
    [409, "TEAMS_TOO_FEW_PEOPLE", "activity:teams.errors.tooFewPeople"],
    [409, "TEAMS_LOCKED", "activity:teams.errors.locked"],
    [409, "ACTIVITY_CANCELLED", "errors:rsvp.cancelled"],
    [429, "RATE_LIMITED", "activity:teams.errors.tooManySuggestions"],
    [500, "INTERNAL", "activity:manage.failed"],
  ]) {
    await serving([[status, refusal(code)]], (api) => assert.rejects(api.suggest("game", 2), { name: "AppError", key }));
  }
  await serving([[503, refusal("UNAVAILABLE")]], (api) => assert.rejects(api.suggest("game", 2), { key: "activity:teams.errors.unavailable" }));
  await serving([[503, refusal("UNAVAILABLE")]], (api) => assert.rejects(api.confirm("game", { teams: [], rosterToken: "", version: 0 }), { key: "activity:manage.failed" }));
});

test("a result is sent with the version of its teams, and null clears it", async () => {
  const saved = playing(TWO, { places: [1, 2] });
  const sent = await serving([[200, saved], [200, playing()]], async (api) => {
    assert.deepEqual(await api.setResult("game", { version: 1, places: [1, 2] }), saved);
    await api.setResult("game", { version: 1, places: null });
  });
  assert.deepEqual(sent, [
    { method: "PUT", path: `${ROOT}/result`, body: { version: 1, places: [1, 2] } },
    { method: "PUT", path: `${ROOT}/result`, body: { version: 1, places: null } },
  ]);
});

test("each refusal of a result says why it was not saved", async () => {
  for (const [status, code, key] of [
    [409, "TEAMS_RESULT_CLOSED", RESULT_CLOSED],
    [409, "TEAMS_OUT_OF_DATE", "activity:teams.errors.resultOutOfDate"],
    [409, "ACTIVITY_CANCELLED", "errors:rsvp.cancelled"],
    [503, "SERVICE_UNAVAILABLE", "activity:manage.failed"],
    [500, "INTERNAL", "activity:manage.failed"],
  ]) {
    await serving([[status, refusal(code)]], (api) => assert.rejects(api.setResult("game", { version: 1, places: null }), { name: "AppError", key }));
  }
});

test("the levels are read from every page of the roster", async () => {
  const page = (items, next_cursor) => [200, { items, next_cursor }];
  const sent = await serving([page([{ id: "a", level: "beginner" }], "p2"), page([{ id: "b", level: null }], null)], async (api) => {
    assert.deepEqual(await api.levels("game"), { a: "beginner", b: null });
  });
  assert.deepEqual(sent.map(({ path }) => path), ["/api/v1/activities/game/rsvps?limit=100", "/api/v1/activities/game/rsvps?cursor=p2&limit=100"]);
});

// ---- What the requests change in the cache

/** A phone that has shown the teams once. `api` answers in place of the server. */
function phone(api, list = NEW) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const reads = [];
  client.setQueryDefaults(teamsKey("game"), { queryFn: async () => (reads.push("teams"), api.read ? api.read() : list) });
  client.setQueryData(teamsKey("game"), list);
  return { client, reads, requests: hostRequests(client, api, "game"), cached: () => client.getQueryData(teamsKey("game")) };
}

test("a suggestion for other people than the page shows reads who is there first", async () => {
  const joined = answer(null, ["a", "b", "c", "d", "e"], { token: "t2" });
  const { reads, requests, cached } = phone({ suggest: async () => suggestion([["a", "b"], ["c", "d", "e"]], "t2"), read: () => joined });
  await requests.suggest(2);
  assert.deepEqual([reads.length, cached().roster_token], [1, "t2"]);
  await requests.suggest(2);
  assert.equal(reads.length, 1);
});

test("confirmed teams show at once, without another read", async () => {
  const saved = answer([["a", "b"], ["c", "d"]], [], { version: 1 });
  const { reads, requests, cached } = phone({ confirm: async () => saved });
  await requests.confirm({ teams: [["a", "b"], ["c", "d"]], rosterToken: "t1", version: 0 });
  assert.deepEqual([cached(), reads.length], [saved, 0]);
});

test("a saved result shows at once, without another read", async () => {
  const saved = playing(TWO, { places: [2, 1] });
  const { reads, requests, cached } = phone({ setResult: async () => saved }, playing());
  assert.equal(await saveResult(teamsBench("game"), playing(), [2, 1], requests.result), true);
  assert.deepEqual([cached(), reads.length], [saved, 0]);
});

// The page still offers it; the 24 hours are over by the time the request arrives.
for (const [what, places, send] of [["a new result", null, [1, 2]], ["another result", [1, 2], [1, 1]], ["clearing it", [1, 2], null]]) {
  test(`${what} that comes after the 24 hours is not saved, the page says so and nothing can change any more`, async () => {
    const open = playing(TWO, { places });
    const over = playing(TWO, { places, can_set_result: false });
    const { client, requests, cached } = phone({ setResult: async () => { throw new AppError(RESULT_CLOSED); }, read: () => over }, open);
    // The Teams tab is open.
    const close = new QueryObserver(client, { queryKey: teamsKey("game"), staleTime: Infinity }).subscribe(() => {});
    // The phone's clock is a minute slow.
    assert.equal(stageAt("28T13:59", cached()), "open");
    if (send) pickPlaces(teamsBench("game"), open, send);
    assert.equal(await saveResult(teamsBench("game"), open, send, requests.result), false);
    close();
    assert.equal(stageAt("28T13:59", cached()), "over");
    // The reason stays: it only goes when the page has what the host asked for.
    assert.deepEqual([formOf(cached()).error, formOf(cached()).settled], [RESULT_CLOSED, false]);
    // What members see is what was there before.
    assert.deepEqual(cached().places, places);
  });
}

test("after a refusal the page reads what is true now, and the reason stays", async () => {
  const { client, requests } = phone({ confirm: async () => { throw new AppError("activity:teams.errors.outOfDate"); } });
  client.setQueryData(["activity", "game"], {});
  await assert.rejects(requests.confirm({}), { key: "activity:teams.errors.outOfDate" });
  assert.deepEqual([teamsKey("game"), ["activity", "game"]].map((key) => client.getQueryState(key).isInvalidated), [true, true]);
});

test("a confirmation that ends after signing out leaves nothing for the next user", async () => {
  const reply = later();
  const { client, requests, cached } = phone({ confirm: () => reply.promise });
  const sent = requests.confirm({});
  client.clear();
  clearTeamsBenches();
  reply.resolve(NEW);
  await assert.rejects(sent, { name: "SessionRequired" });
  assert.equal(cached(), undefined);
});
