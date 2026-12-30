import {
  activityFormValues,
  webFormSchema,
  activityTimes,
  createSchema,
  createValues,
  feeMinorUnits,
  type WebFormValues,
} from "../../lib/schemas";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { draftView } from "../../test/draft";
import { server } from "../../test/server";
import { clearDraft, EMPTY_VALUES, readDraft, writeDraft, type LocalDraft } from "./draft";
import { toInstant } from "./details";
import { activityBody, createAndPublish, placeLine } from "./publish";

const CSRF = "test-csrf-token";
const NOW = new Date("2026-12-17T02:00:00Z"); // 10:00 in Kuala Lumpur
const VALID: WebFormValues = {
  ...EMPTY_VALUES,
  title: "Friday doubles",
  category_id: "cat-badminton",
  date: "2026-12-18",
  start: "20:00",
  end: "22:00",
  area_id: "area-pj",
  venue: "Court One",
  address: "1 Jalan SS2",
};

function issues(values: WebFormValues, original?: WebFormValues) {
  const result = webFormSchema(() => NOW, toInstant, original).safeParse(values);
  const found: Record<string, string> = {};
  for (const issue of result.error?.issues ?? []) found[issue.path.join(".")] ??= issue.message;
  return found;
}

describe("create schema", () => {
  it("reads times as Malaysia time and puts an earlier end on the next day", () => {
    expect(activityTimes(VALID, toInstant)).toEqual({
      starts_at: "2026-12-18T12:00:00.000Z",
      ends_at: "2026-12-18T14:00:00.000Z",
    });
    expect(activityTimes({ ...VALID, start: "22:00", end: "01:00" }, toInstant)).toEqual({
      starts_at: "2026-12-18T14:00:00.000Z",
      ends_at: "2026-12-18T17:00:00.000Z",
    });
  });

  it("accepts a valid form", () => {
    expect(issues(VALID)).toEqual({});
  });

  it("needs a start 15 minutes to 180 days ahead and an end within 12 hours", () => {
    const start = { start: "activity:create.startLimit" };
    expect(issues({ ...VALID, date: "2026-12-17", start: "10:14", end: "11:30" })).toEqual(start);
    expect(issues({ ...VALID, date: "2026-12-17", start: "10:15", end: "11:30" })).toEqual({});
    expect(issues({ ...VALID, date: "2027-06-15", start: "10:00", end: "11:00" })).toEqual({});
    expect(issues({ ...VALID, date: "2027-06-15", start: "10:01", end: "11:00" })).toEqual(start);
    expect(issues({ ...VALID, start: "08:00", end: "20:01" })).toEqual({
      end: "activity:create.endLimit",
    });
    expect(issues({ ...VALID, start: "20:00", end: "20:00" })).toEqual({
      end: "activity:create.endLimit",
    });
  });

  it("checks the start of an edit only when the edit changes it", () => {
    const soon = { ...VALID, date: "2026-12-17", start: "10:05", end: "11:00" };
    expect(issues({ ...soon, end: "11:30" }, soon)).toEqual({});
    expect(issues({ ...soon, start: "10:10" }, soon)).toEqual({
      start: "activity:create.startLimit",
    });
  });

  it("has the text limits of the API", () => {
    const long = "errors:validation.tooLong";
    expect(issues({ ...VALID, title: "Go" })).toEqual({});
    expect(issues({ ...VALID, title: "G" })).toEqual({ title: "activity:create.titleLimit" });
    expect(issues({ ...VALID, venue: "x".repeat(120), address: "x".repeat(300) })).toEqual({});
    const place = { venue: "x".repeat(121), address: "x".repeat(301) };
    expect(issues({ ...VALID, ...place })).toEqual({ venue: long, address: long });
    // A saved venue is not checked again: only its ID is sent.
    expect(issues({ ...VALID, ...place, venue_id: "venue-old" })).toEqual({});
    expect(issues({ ...VALID, meeting_point: "x".repeat(200) })).toEqual({});
    expect(issues({ ...VALID, meeting_point: "x".repeat(201) })).toEqual({ meeting_point: long });
    expect(issues({ ...VALID, tags: ["a", "b", "c", "d", "e", "f"] })).toHaveProperty("tags");

    const note = { ...VALID, fee: "5", payment_note: "x".repeat(501) };
    expect(issues({ ...note, paid: true })).toEqual({ payment_note: long });
    expect(issues({ ...note, paid: true }, { ...note, paid: true })).toEqual({});
    expect(issues({ ...note, paid: false })).toEqual({});
  });

  it("keeps the App's form as it is: a new field there would lose the drafts on phones", () => {
    expect(createValues.shape).not.toHaveProperty("meeting_point");
    expect(createValues.shape).not.toHaveProperty("tags");
    expect(activityFormValues.shape).not.toHaveProperty("teams_enabled");
    const app = createSchema(() => NOW, toInstant).parse(VALID);
    expect(app).not.toHaveProperty("meeting_point");
  });

  it("checks spots, minimum players, waitlist and levels", () => {
    expect(issues({ ...VALID, max_players: 1 })).toMatchObject({
      max_players: "activity:create.spotsLimit",
    });
    expect(issues({ ...VALID, max_players: 101 })).toMatchObject({
      max_players: "activity:create.spotsLimit",
    });
    expect(issues({ ...VALID, max_players: 6, min_players: 7 })).toEqual({
      min_players: "activity:create.minLimit",
    });
    expect(issues({ ...VALID, waitlist: 51 })).toEqual({
      waitlist: "activity:create.waitlistLimit",
    });
    expect(issues({ ...VALID, level: "expert" as never })).toHaveProperty("level");
  });

  it("takes a paid fee of RM 1 to 500 with up to two decimals", () => {
    expect(feeMinorUnits({ paid: false, fee: "abc" })).toBe(0);
    expect(feeMinorUnits({ paid: true, fee: "12.50" })).toBe(1250);
    expect(feeMinorUnits({ paid: true, fee: "500" })).toBe(50000);
    for (const fee of ["0.99", "500.01", "12.345", "", "RM5"]) {
      expect(feeMinorUnits({ paid: true, fee }), fee).toBeNull();
    }
    expect(issues({ ...VALID, paid: true, fee: "0.5" })).toEqual({
      fee: "activity:create.feeLimit",
    });
  });

  it("requires the title, category, time and place", () => {
    expect(issues({ ...EMPTY_VALUES })).toMatchObject({
      title: "activity:create.titleLimit",
      category_id: "errors:validation.required",
      date: "errors:validation.required",
      area_id: "errors:validation.required",
      venue: "errors:validation.required",
      address: "errors:validation.required",
    });
  });
});

describe("device draft", () => {
  afterEach(() => localStorage.clear());

  it("keeps one draft per account", () => {
    writeDraft("ada", { values: VALID, server: { id: "a1", version: 1, slug: "s" } });
    expect(readDraft("ada")).toEqual({
      values: VALID,
      server: { id: "a1", version: 1, slug: "s" },
      pending: false,
    });
    expect(readDraft("bo")).toBeNull();
    clearDraft("ada");
    expect(readDraft("ada")).toBeNull();
  });

  it("remembers that the host typed the minimum", () => {
    writeDraft("ada", { values: VALID, ownMinimum: true });
    expect(readDraft("ada")).toMatchObject({ ownMinimum: true });
    // A draft from before this was kept: any other minimum than the usual one was typed.
    writeDraft("ada", { values: { ...VALID, min_players: 5 } });
    expect(readDraft("ada")).toMatchObject({ ownMinimum: true });
    writeDraft("ada", { values: { ...VALID, max_players: 5, min_players: 5 } });
    expect(readDraft("ada")).not.toHaveProperty("ownMinimum");
  });

  it("still reads a draft from before the meeting point, the tags and teams", () => {
    const before: Partial<WebFormValues> = { ...VALID };
    delete before.meeting_point;
    delete before.tags;
    delete before.teams_enabled;
    localStorage.setItem("gatherx.create.ada", JSON.stringify({ values: before }));
    expect(readDraft("ada")?.values).toEqual(VALID);
    const values = {
      ...VALID,
      meeting_point: "Main entrance",
      tags: ["badminton"],
      teams_enabled: true,
    };
    writeDraft("ada", { values });
    expect(readDraft("ada")?.values).toEqual(values);
  });

  it("ignores a saved copy that does not match the form", () => {
    localStorage.setItem("gatherx.create.ada", JSON.stringify({ values: { title: "x" } }));
    expect(readDraft("ada")).toBeNull();
    localStorage.setItem("gatherx.create.ada", "{not json");
    expect(readDraft("ada")).toBeNull();
  });
});

type Calls = {
  venues: unknown[];
  creates: unknown[];
  keys: (string | null)[];
  publishes: unknown[];
  reads: number;
};

function backend({
  create = "ok",
  publish = "ok",
  afterPublish = "draft",
  conflict = false,
  content = {},
}: {
  /** What the draft says on the server, when that is not what was sent. */
  content?: object;
  conflict?: boolean;
  create?: "ok" | "lost";
  publish?: "ok" | "lost" | "stale" | "overlap";
  afterPublish?: "draft" | "published";
} = {}): Calls {
  const calls: Calls = { venues: [], creates: [], keys: [], publishes: [], reads: 0 };
  const activity = {
    ...draftView(activityBody(VALID, "venue-new"), VALID),
    ...content,
    id: "act-1",
    version: 1,
    public_slug: "AbCdE12345",
    status: "draft",
  };
  server.use(
    http.post("*/api/v1/venues", async ({ request }) => {
      calls.venues.push(await request.json());
      return HttpResponse.json({
        id: "venue-new",
        area_id: "area-pj",
        name: "Court One",
        address: conflict ? "9 Jalan Lama" : "1 Jalan SS2",
        address_conflict: conflict,
        existing_address: conflict ? "9 Jalan Lama" : null,
      });
    }),
    http.post("*/api/v1/activities", async ({ request }) => {
      calls.creates.push(await request.json());
      calls.keys.push(request.headers.get("Idempotency-Key"));
      if (create === "lost" && calls.keys.length === 1) return HttpResponse.error();
      return HttpResponse.json(activity, { status: 201 });
    }),
    http.post("*/api/v1/activities/act-1/publish", async ({ request }) => {
      calls.publishes.push(await request.json());
      if (publish === "lost") return HttpResponse.json({}, { status: 504 });
      if (publish === "stale" || publish === "overlap") {
        const code = publish === "stale" ? "STALE_ACTIVITY_VERSION" : "RSVP_TIME_CONFLICT";
        return HttpResponse.json({ error: { code, message: code } }, { status: 409 });
      }
      return HttpResponse.json({ ...activity, status: "published", version: 2 });
    }),
    http.get("*/api/v1/activities/act-1", () => {
      calls.reads += 1;
      return HttpResponse.json(
        afterPublish === "published"
          ? { ...activity, status: "published", version: 2 }
          : { ...activity, version: 3 },
      );
    }),
  );
  return calls;
}

function recorder() {
  const saved: LocalDraft[] = [];
  return { saved, save: (draft: LocalDraft) => saved.push(draft) };
}

describe("createAndPublish", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it("creates the venue and the draft, then publishes with the host's choice", async () => {
    const calls = backend();
    const { saved, save } = recorder();
    const outcome = await createAndPublish({ values: { ...VALID, host_plays: false } }, save);
    expect(outcome).toMatchObject({ kind: "published", activity: { status: "published" } });
    expect(calls.venues).toEqual([
      { area_id: "area-pj", name: "Court One", address: "1 Jalan SS2" },
    ]);
    expect(calls.creates[0]).toMatchObject({
      venue_id: "venue-new",
      starts_at: "2026-12-18T12:00:00.000Z",
      fee_minor_units: 0,
      payment_note: null,
      visibility: "public",
    });
    expect(calls.publishes).toEqual([{ version: 1, host_plays: false }]);
    // Marked pending before the create, then the server draft is kept.
    expect(saved.map((draft) => [draft.pending, draft.server?.id])).toEqual([
      [true, undefined],
      [undefined, "act-1"],
      [undefined, "act-1"],
    ]);
  });

  it("reuses a venue the user already has", async () => {
    const calls = backend();
    await createAndPublish({ values: { ...VALID, venue_id: "venue-mine" } }, recorder().save);
    expect(calls.venues).toEqual([]);
    expect(calls.creates[0]).toMatchObject({ venue_id: "venue-mine" });
  });

  it("creates nothing when the name is already saved with another address", async () => {
    const calls = backend({ conflict: true });
    const { saved, save } = recorder();
    expect(await createAndPublish({ values: VALID }, save)).toMatchObject({
      kind: "address_conflict",
      venue: { id: "venue-new", name: "Court One", address: "9 Jalan Lama" },
    });
    expect(calls.creates).toEqual([]);
    expect(calls.publishes).toEqual([]);
    expect(saved).toEqual([]);
  });

  it("replays the exact create request after losing its response", async () => {
    const calls = backend({ create: "lost" });
    const { saved, save } = recorder();
    await expect(createAndPublish({ values: VALID }, save)).rejects.toMatchObject({
      uncertain: true,
    });
    const pending = saved.at(-1)!;
    expect(pending).toMatchObject({ values: VALID, pending: true });
    expect(await createAndPublish(pending, save)).toMatchObject({ kind: "published" });
    expect(calls.keys).toEqual([pending.request?.key, pending.request?.key]);
    expect(calls.creates).toEqual([pending.request?.body, pending.request?.body]);
    expect(calls.venues).toHaveLength(1);
  });

  it("keeps older unidentifiable submissions for an explicit retry", async () => {
    const calls = backend();
    const { save } = recorder();
    expect(await createAndPublish({ values: VALID, pending: true }, save)).toEqual({
      kind: "unresolved",
    });
    expect(calls.creates).toEqual([]);
  });

  it("settles a publish with no answer by reading the draft", async () => {
    backend({ publish: "lost", afterPublish: "published" });
    const server = { id: "act-1", version: 1, slug: "AbCdE12345" };
    const outcome = await createAndPublish({ values: VALID, server }, recorder().save);
    expect(outcome).toMatchObject({ kind: "published" });
  });

  it("keeps the current version when the publish did not go through", async () => {
    const calls = backend({ publish: "stale" });
    const { saved, save } = recorder();
    const server = { id: "act-1", version: 1, slug: "AbCdE12345" };
    const failed = await createAndPublish({ values: VALID, server }, save).catch((e: unknown) => e);
    expect(failed).toMatchObject({ code: "STALE_ACTIVITY_VERSION" });
    // Only the version is another one, so it is tried again: three times at most.
    expect(calls.publishes).toMatchObject([{ version: 3 }, { version: 3 }, { version: 3 }]);
    expect(saved.at(-1)?.server?.version).toBe(3);
  });

  it("reports a host seat overlap without reading the draft after it", async () => {
    const calls = backend({ publish: "overlap" });
    const server = { id: "act-1", version: 1, slug: "AbCdE12345" };
    const failed = await createAndPublish({ values: VALID, server }, recorder().save).catch(
      (e: unknown) => e,
    );
    expect(failed).toMatchObject({
      code: "RSVP_TIME_CONFLICT",
      key: "activity:create.overlapJoining",
    });
    expect(calls.reads).toBe(1);
  });

  it("shows a lost create that was edited since, and does not publish it", async () => {
    const calls = backend({ create: "lost", content: { title: "Saturday doubles" } });
    const { saved, save } = recorder();
    await createAndPublish({ values: VALID }, save).catch(() => undefined);
    const failed = await createAndPublish(saved.at(-1)!, save).catch((e: unknown) => e);
    expect(failed).toMatchObject({ key: "errors:rsvp.stale" });
    expect(calls.publishes).toEqual([]);
    expect(saved.at(-1)).toMatchObject({
      values: { title: "Saturday doubles", venue_id: "venue-new" },
      server: { id: "act-1" },
    });
    expect(saved.at(-1)).not.toHaveProperty("pending");
  });
});

describe("activityBody", () => {
  it("sends the meeting point, the tags and teams only when there are some", () => {
    const body = activityBody(VALID, "venue-1");
    expect(body).not.toHaveProperty("meeting_point");
    expect(body).not.toHaveProperty("tags");
    expect(body).not.toHaveProperty("teams_enabled");
    expect(activityBody({ ...VALID, teams_enabled: true }, "venue-1").teams_enabled).toBe(true);
    expect(
      activityBody({ ...VALID, meeting_point: "  Main entrance ", tags: ["badminton"] }, "venue-1"),
    ).toMatchObject({ meeting_point: "Main entrance", tags: ["badminton"] });
  });
});

describe("too many in an hour", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });
  const refused = () =>
    HttpResponse.json({ error: { code: "RATE_LIMITED", message: "x" } }, { status: 429 });

  it.each([
    ["places", "*/api/v1/venues", "activity:create.placesLimit"],
    ["activities", "*/api/v1/activities", "activity:create.activitiesLimit"],
  ])("names the %s and leaves the draft open", async (_, path, key) => {
    backend();
    server.use(http.post(path, refused));
    const { saved, save } = recorder();
    await expect(createAndPublish({ values: VALID }, save)).rejects.toMatchObject({
      key,
      code: "RATE_LIMITED",
      uncertain: false,
    });
    expect(saved.at(-1)?.request).toBeUndefined();
    expect(saved.at(-1)?.pending).toBeUndefined();
  });
});

describe("placeLine", () => {
  it("names the area once", () => {
    expect(placeLine("Court One", "12 Jalan SS2/24, Petaling Jaya", "Petaling Jaya")).toBe(
      "Court One, 12 Jalan SS2/24, Petaling Jaya",
    );
    expect(placeLine("Court One", "12 Jalan SS2/24", "Petaling Jaya")).toBe(
      "Court One, 12 Jalan SS2/24, Petaling Jaya",
    );
    expect(placeLine("", "", "Petaling Jaya")).toBe("Petaling Jaya");
  });
});
