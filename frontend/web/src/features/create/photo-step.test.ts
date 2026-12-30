import { File as NodeFile } from "node:buffer";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftView } from "../../test/draft";
import { server } from "../../test/server";
import { EMPTY_VALUES, readDraft, writeDraft, type LocalDraft } from "./draft";
import { readAgain, SETTLES, type ChosenPhoto, type OnServer } from "./photo-step";
import { activityBody, createAndPublish } from "./publish";

const VALUES = {
  ...EMPTY_VALUES,
  title: "Friday doubles",
  category_id: "cat-badminton",
  date: "2026-12-18",
  start: "20:00",
  end: "22:00",
  area_id: "area-pj",
  venue: "Court One",
  venue_id: "venue-mine",
};
const OLD = "/media/cover/old.webp";
const chosen = (id: string): ChosenPhoto => ({ id, file: new Blob([id]), url: `blob:${id}` });
const A = chosen("A");
const B = chosen("B");

/** What a request for the photo meets: an answer, or a connection that breaks before or after. */
type Way = number | "broken" | "answer lost" | "stuck";

/**
 * A server that keeps one draft. A photo raises its version, and a publish that names another
 * version is refused, as on the real one.
 */
function backend(over: { cover_url?: string | null; status?: string; version?: number } = {}) {
  let activity = {
    ...draftView(activityBody(VALUES, "venue-mine"), VALUES),
    id: "act-1",
    public_slug: "AbCdE12345",
    status: "draft",
    version: 1,
    cover_url: null as string | null,
    ...over,
  };
  const change = (by: Partial<typeof activity>) =>
    (activity = { ...activity, ...by, version: activity.version + 1 });
  const refused = (status: number, code = "X") =>
    HttpResponse.json({ error: { code, message: "x" } }, { status });
  const world = {
    /** Every request, in the order in which they came. */
    log: [] as string[],
    creates: [] as object[],
    way: 200 as Way,
    readable: true,
    removable: true,
    /** Once, right before the next publish is looked at. */
    beforePublish: undefined as undefined | (() => void),
    /** The same for the next photo, before its version is looked at. */
    beforePhoto: undefined as undefined | (() => void),
    /** The version that each photo was sent for. */
    sentFor: [] as (string | null)[],
    cancelled: 0,
    /** A photo gets there, whatever became of its request. */
    arrive: (name: string) => change({ cover_url: `/media/cover/${name}-late.webp` }),
    change,
    get activity() {
      return activity;
    },
  };
  server.use(
    http.post("*/api/v1/activities", async ({ request }) => {
      world.log.push("create");
      world.creates.push((await request.json()) as object);
      return HttpResponse.json(activity, { status: 201 });
    }),
    http.get("*/api/v1/activities/act-1", () => {
      world.log.push("read");
      return world.readable ? HttpResponse.json(activity) : HttpResponse.error();
    }),
    http.post("*/api/v1/activities/act-1/cover", async ({ request }) => {
      const file = (await request.clone().formData()).get("file") as File;
      const name = await file.text();
      world.log.push(`send ${name}`);
      if (world.way === "stuck")
        return new Promise<never>(() =>
          request.signal.addEventListener("abort", () => (world.cancelled += 1)),
        );
      if (world.way === "broken") return HttpResponse.error();
      if (typeof world.way === "number" && world.way !== 200) return refused(world.way);
      world.beforePhoto?.();
      world.beforePhoto = undefined;
      const version = new URL(request.url).searchParams.get("version");
      world.sentFor.push(version);
      if (version !== null && Number(version) !== activity.version)
        return refused(409, "STALE_ACTIVITY_VERSION");
      const saved = change({ cover_url: `/media/cover/${name}.webp` });
      return world.way === "answer lost"
        ? HttpResponse.error()
        : HttpResponse.json({ cover_url: saved.cover_url, version: saved.version });
    }),
    http.delete("*/api/v1/activities/act-1/cover", () => {
      world.log.push("remove");
      if (!world.removable) return refused(500);
      if (activity.cover_url) change({ cover_url: null });
      return new HttpResponse(null, { status: 204 });
    }),
    http.post("*/api/v1/activities/act-1/publish", async ({ request }) => {
      const { version } = (await request.json()) as { version: number };
      world.beforePublish?.();
      world.beforePublish = undefined;
      world.log.push(`publish ${version}`);
      if (version !== activity.version) return refused(409, "STALE_ACTIVITY_VERSION");
      return HttpResponse.json(change({ status: "published" }));
    }),
  );
  return world;
}

/** The page's side: what it keeps, and the next press of the button. */
function page(first: LocalDraft = { values: VALUES, photo: "chosen" }) {
  let draft = first;
  const press = (
    photo: ChosenPhoto | null = A,
    over: Partial<LocalDraft> = {},
    onSending?: (sending: boolean) => void,
  ) => createAndPublish({ ...draft, ...over }, (next) => (draft = next), { photo, onSending });
  return {
    press,
    without: () => press(null, { photo: "removed" }),
    failing: (photo?: ChosenPhoto, over?: Partial<LocalDraft>) =>
      press(photo, over).then(
        () => expect.fail("it was published"),
        (cause: unknown) => cause,
      ),
    get draft() {
      return draft;
    },
  };
}
const onServer = (cover?: string): LocalDraft => ({
  values: VALUES,
  photo: "chosen",
  server: { id: "act-1", version: 1, slug: "AbCdE12345", ...(cover ? { cover } : {}) },
});

/** The time limits that were asked for, and a way to let one pass. */
const limits: { ms: number; pass: () => void }[] = [];

beforeEach(() => {
  document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
  // Node's fetch puts a form's file in the global File, and sends nothing of jsdom's.
  vi.stubGlobal("File", NodeFile);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime("2026-12-17T02:00:00Z");
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const limit = new AbortController();
    limits.push({ ms, pass: () => limit.abort() });
    return limit.signal;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  limits.length = 0;
  localStorage.clear();
  document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
});

describe("the photo on the way to publishing", () => {
  it("goes to the draft first, and its version is the one that is published", async () => {
    const world = backend();
    const host = page();
    expect(await host.press()).toMatchObject({ kind: "published" });
    expect(world.log).toEqual(["create", "send A", "publish 2"]);
    expect(world.creates[0]).not.toHaveProperty("photo");
    expect(world.activity).toMatchObject({ status: "published", cover_url: "/media/cover/A.webp" });
    expect(host.draft).toMatchObject({ published: true });
    expect(host.draft.photo).toBeUndefined();
  });

  it.each([
    [409, "activity:photo.closed"],
    [413, "activity:photo.unusable"],
    [415, "activity:photo.unusable"],
    [422, "activity:photo.unusable"],
    [429, "activity:photo.tooOften"],
    [503, "activity:photo.failed"],
  ])(
    "is refused with %i: nothing is public, and the same draft is used again",
    async (way, key) => {
      const world = backend();
      const host = page();
      world.way = way;
      expect(await host.failing()).toMatchObject({ key, uncertain: false });
      expect(world.log).toEqual(["create", "send A"]);
      expect(world.activity.status).toBe("draft");
      expect(host.draft).toMatchObject({ photo: "chosen", server: { id: "act-1", version: 1 } });
      expect(host.draft.server).not.toHaveProperty("unsure");

      world.way = 200;
      await host.press();
      expect(world.log).toEqual(["create", "send A", "read", "send A", "publish 2"]);
    },
  );

  it("is refused, and the host publishes without it at once", async () => {
    const world = backend();
    const host = page();
    world.way = 413;
    await host.failing();
    await host.without();
    expect(world.log).toEqual(["create", "send A", "read", "publish 1"]);
    expect(world.activity).toMatchObject({ status: "published", cover_url: null });
  });

  it.each([null, OLD])(
    "arrived, but its answer is lost: another address says so (before: %s)",
    async (cover_url) => {
      const world = backend({ cover_url });
      const host = page();
      world.way = "answer lost";
      expect(await host.press()).toMatchObject({ kind: "published" });
      expect(world.log).toEqual(["create", "send A", "read", "publish 2"]);
      expect(world.activity.cover_url).toBe("/media/cover/A.webp");
    },
  );

  it("did not arrive: the photo from before does not count as the new one", async () => {
    const world = backend({ cover_url: OLD });
    const host = page();
    world.way = "broken";
    expect(await host.failing()).toMatchObject({ key: "activity:photo.failed", uncertain: true });
    expect(world.log).toEqual(["create", "send A", "read"]);
    expect(world.activity).toMatchObject({ status: "draft", cover_url: OLD });
    expect(host.draft).toMatchObject({ photo: "chosen", server: { cover: OLD } });

    world.way = 200;
    await host.press();
    expect(world.log.slice(3)).toEqual(["read", "send A", "publish 2"]);
    expect(world.activity.cover_url).toBe("/media/cover/A.webp");
  });

  it("is cancelled after a minute, and only then the draft is read", async () => {
    const world = backend();
    const host = page();
    world.way = "stuck";
    const until = Date.now() + 60_000 + SETTLES;
    const failed = host.failing();
    await vi.waitFor(() => expect(world.log).toEqual(["create", "send A"]));
    // Kept before it was sent: the page can be closed now.
    expect(host.draft.server?.unsure?.photo).toBe("A");
    // Waiting moves the clock in steps of 50 ms.
    expect(host.draft.server!.unsure!.until - until).toBeLessThan(1000);
    expect(host.draft.server!.unsure!.until - until).toBeGreaterThanOrEqual(0);
    expect(limits.map(({ ms }) => ms)).toEqual([60_000]);
    limits[0]!.pass();
    expect(await failed).toMatchObject({ key: "activity:photo.failed", uncertain: true });
    expect(world.cancelled).toBe(1);
    expect(world.log).toEqual(["create", "send A", "read"]);
    expect(world.activity.status).toBe("draft");

    // It got there after all: that is found out, and it is not sent a second time.
    world.arrive("A");
    await host.press();
    expect(world.log.slice(3)).toEqual(["read", "publish 2"]);
    expect(world.creates).toHaveLength(1);
    expect(world.activity).toMatchObject({
      status: "published",
      cover_url: "/media/cover/A-late.webp",
    });
  });

  it("is not sent again before the draft could be read", async () => {
    const world = backend();
    const host = page();
    world.way = "answer lost";
    world.readable = false;
    await host.failing();
    expect(await host.failing()).toMatchObject({ key: "activity:photo.failed" });
    expect(world.log).toEqual(["create", "send A", "read", "read"]);
    world.readable = true;
    await host.press();
    expect(world.log.slice(4)).toEqual(["read", "publish 2"]);
  });

  it("is not sent to an activity that turns out to be published", async () => {
    const world = backend();
    const host = page();
    world.way = "broken";
    await host.failing();
    world.change({ status: "published" });
    expect(await host.press()).toMatchObject({ kind: "published" });
    expect(world.log.slice(3)).toEqual(["read"]);
    expect(host.draft.published).toBe(true);
  });
});

describe("publishing without the photo", () => {
  it("takes the photo from before away too", async () => {
    const world = backend({ cover_url: OLD });
    const host = page(onServer(OLD));
    await host.without();
    expect(world.log).toEqual(["remove", "read", "publish 2"]);
    expect(world.activity).toMatchObject({ status: "published", cover_url: null });
  });

  it("waits until the cancelled photo cannot come any more, and removes it when it did", async () => {
    const world = backend();
    const host = page();
    world.way = "broken";
    await host.failing();
    const done = host.without();
    await vi.advanceTimersByTimeAsync(SETTLES - 1000);
    expect(world.log).toEqual(["create", "send A", "read"]);
    world.arrive("A");
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(world.log.slice(3)).toEqual(["remove", "read", "publish 3"]);
    expect(world.creates).toHaveLength(1);
    expect(world.activity).toMatchObject({ status: "published", cover_url: null });
  });

  it("waits no longer after a reload in the middle of sending", async () => {
    const world = backend();
    const draft = onServer() as OnServer;
    draft.server.unsure = { photo: "A", until: Date.now() + 80_000 };
    const done = page(draft).without();
    await vi.advanceTimersByTimeAsync(SETTLES);
    await done;
    expect(world.log).toEqual(["remove", "read", "publish 1"]);
  });

  it("does not wait again when the host took that long to decide", async () => {
    const world = backend();
    const host = page();
    world.way = "broken";
    await host.failing();
    vi.setSystemTime(Date.now() + SETTLES);
    await host.without();
    expect(world.log.slice(3)).toEqual(["remove", "read", "publish 1"]);
  });

  it("removes a photo that comes right before the publish, and names the newest version", async () => {
    const world = backend();
    const host = page();
    world.way = "broken";
    await host.failing();
    vi.setSystemTime(Date.now() + SETTLES);
    world.beforePublish = () => world.arrive("A");
    expect(await host.without()).toMatchObject({ kind: "published" });
    expect(world.log.slice(3)).toEqual([
      "remove",
      "read",
      "publish 1",
      "read",
      "remove",
      "read",
      "publish 3",
    ]);
    expect(world.creates).toHaveLength(1);
    expect(world.activity).toMatchObject({ status: "published", cover_url: null });
  });

  it("publishes nothing while the photo cannot be removed, and still wants none afterwards", async () => {
    const world = backend({ cover_url: OLD });
    const host = page(onServer(OLD));
    world.removable = false;
    expect(await host.without().catch((cause: unknown) => cause)).toMatchObject({
      key: "activity:create.failed",
    });
    expect(world.log).toEqual(["remove"]);
    world.removable = true;
    await host.without();
    expect(world.activity).toMatchObject({ status: "published", cover_url: null });
  });
});

describe("another photo after one without an answer", () => {
  it("is sent when the first cannot overtake it any more", async () => {
    const world = backend();
    const host = page();
    world.way = "broken";
    await host.failing();
    world.way = 200;
    const done = host.press(B);
    await vi.advanceTimersByTimeAsync(SETTLES - 1000);
    expect(world.log).not.toContain("send B");
    world.arrive("A");
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(world.log.slice(3)).toEqual(["read", "send B", "publish 3"]);
    expect(world.activity.cover_url).toBe("/media/cover/B.webp");
  });

  it("is sent again when the first came in its place all the same", async () => {
    const world = backend();
    const host = page();
    world.way = "broken";
    await host.failing();
    world.way = 200;
    vi.setSystemTime(Date.now() + SETTLES);
    world.beforePublish = () => world.arrive("A");
    await host.press(B);
    expect(world.log.slice(3)).toEqual([
      "read",
      "send B",
      "publish 2",
      "read",
      "send B",
      "publish 4",
    ]);
    expect(world.activity).toMatchObject({
      status: "published",
      cover_url: "/media/cover/B.webp",
    });
  });
});

describe("a change by somebody else", () => {
  /** The host changed the draft on Manage. */
  const EDIT = { title: "Saturday doubles", max_players: 12 };
  const shows = {
    title: "Saturday doubles",
    max_players: 12,
    host_plays: true,
    category_id: "cat-badminton",
  };

  it("stops the publish when the draft says something else now, and the next press is for that", async () => {
    const world = backend();
    const host = page();
    world.beforePublish = () => world.change(EDIT);
    expect(await host.failing()).toMatchObject({ key: "errors:rsvp.stale" });
    expect(world.log).toEqual(["create", "send A", "publish 2", "read"]);
    expect(world.activity.status).toBe("draft");
    expect(host.draft).toMatchObject({ values: shows, server: { version: 3 } });
    await host.press();
    expect(world.log.slice(4)).toEqual(["read", "publish 3"]);
    expect(world.activity).toMatchObject({ ...EDIT, cover_url: "/media/cover/A.webp" });
  });

  it("is found before the photo is sent, and the photo waits for the next press", async () => {
    const world = backend();
    world.change(EDIT);
    const host = page(onServer());
    expect(await host.failing()).toMatchObject({ key: "errors:rsvp.stale" });
    expect(world.log).toEqual(["read"]);
    expect(host.draft).toMatchObject({ photo: "chosen", values: shows, server: { version: 2 } });
    await host.press();
    expect(world.log.slice(1)).toEqual(["read", "send A", "publish 3"]);
  });

  it("is no question for the host when only the photo or the version is another one", async () => {
    const world = backend();
    const host = page();
    world.beforePublish = () => world.change({ cover_url: OLD });
    expect(await host.press()).toMatchObject({ kind: "published" });
    expect(world.log).toEqual(["create", "send A", "publish 2", "read", "publish 3"]);
    expect(world.activity.cover_url).toBe(OLD);
  });

  it("does not go on for ever when the version never stays the same", async () => {
    const world = backend();
    const host = page();
    const again = () => {
      world.change({});
      queueMicrotask(() => (world.beforePublish = again));
    };
    world.beforePublish = again;
    expect(await host.failing()).toMatchObject({ code: "STALE_ACTIVITY_VERSION" });
    expect(world.log.filter((step) => step.startsWith("publish"))).toHaveLength(3);
    expect(world.activity.status).toBe("draft");
  });

  it("is noticed when a photo without an answer is looked for", async () => {
    const world = backend();
    const host = page();
    world.way = "broken";
    const failed = host.failing();
    world.change(EDIT);
    expect(await failed).toMatchObject({ key: "errors:rsvp.stale" });
    expect(host.draft).toMatchObject({ photo: "chosen", values: shows });
  });
});

describe("a photo that comes too late", () => {
  it("names the version it is for, also on the next try", async () => {
    const world = backend({ version: 4 });
    const host = page();
    world.way = 503;
    await host.failing();
    world.way = 200;
    await host.press();
    expect(world.sentFor).toEqual(["4"]);
  });

  it("takes the place of nothing once the activity is published, and counts as published", async () => {
    const world = backend();
    const host = page();
    world.beforePhoto = () => world.change({ status: "published", cover_url: OLD });
    expect(await host.press()).toMatchObject({ kind: "published" });
    expect(world.log).toEqual(["create", "send A", "read"]);
    expect(world.activity.cover_url).toBe(OLD);
    expect(host.draft.published).toBe(true);
  });

  it("stops when the draft says something else, and is sent after the next press", async () => {
    const world = backend();
    const host = page();
    world.beforePhoto = () => world.change({ title: "Saturday doubles" });
    expect(await host.failing()).toMatchObject({ key: "errors:rsvp.stale" });
    expect(world.log).toEqual(["create", "send A", "read"]);
    expect(host.draft).toMatchObject({ photo: "chosen", values: { title: "Saturday doubles" } });
    expect(host.draft.server).not.toHaveProperty("unsure");
    await host.press();
    expect(world.sentFor).toEqual(["1", "2"]);
    expect(world.activity).toMatchObject({ status: "published", title: "Saturday doubles" });
  });

  it("is sent again at once when only the version is another one", async () => {
    const world = backend();
    const host = page();
    world.beforePhoto = () => world.change({ cover_url: OLD });
    expect(await host.press()).toMatchObject({ kind: "published" });
    expect(world.log).toEqual(["create", "send A", "read", "send A", "publish 3"]);
    expect(world.activity.cover_url).toBe("/media/cover/A.webp");
  });

  it("is sent three times at most", async () => {
    const world = backend();
    const host = page();
    const again = () => {
      world.change({});
      queueMicrotask(() => (world.beforePhoto = again));
    };
    world.beforePhoto = again;
    expect(await host.failing()).toMatchObject({ key: "activity:photo.failed", stale: true });
    expect(world.sentFor).toEqual(["1", "2", "3"]);
    expect(world.activity).toMatchObject({ status: "draft", cover_url: null });
    expect(host.draft).toMatchObject({ photo: "chosen" });
  });
});

it("is not called sending any more while the draft is read", async () => {
  const world = backend();
  world.way = "answer lost";
  await page().press(A, {}, (sending) => world.log.push(sending ? "sending" : "sent"));
  expect(world.log).toEqual(["create", "sending", "send A", "sent", "read", "publish 2"]);
});

describe("the draft on the device", () => {
  const unsure = { photo: "A", until: 1 };
  it("remembers the photo's state, never the photo", () => {
    const draft: LocalDraft = {
      values: VALUES,
      photo: "chosen",
      server: { id: "act-1", version: 2, slug: "s", cover: OLD, unsure },
    };
    writeDraft("ada", draft);
    expect(readDraft("ada")).toMatchObject(draft);
    localStorage.setItem(
      "gatherx.create.ada",
      JSON.stringify({
        values: VALUES,
        photo: "x",
        server: { id: "a", version: 1, slug: "s", unsure: {} },
      }),
    );
    expect(readDraft("ada")).not.toHaveProperty("photo");
    expect(readDraft("ada")?.server).toEqual({ id: "a", version: 1, slug: "s" });
  });

  it("finds the photo that arrived after its page was closed", async () => {
    const world = backend({ cover_url: OLD });
    const opened = onServer(OLD) as OnServer;
    opened.server.unsure = { photo: "A", until: Date.now() + 80_000 };
    // Not there yet. The request ended with its page, so it cannot take the whole minute any more.
    const early = await readAgain(opened);
    expect(early).toMatchObject({ photo: "chosen", server: { cover: OLD } });
    expect(early?.server.unsure?.until).toBe(Date.now() + SETTLES);
    world.arrive("A");
    const now = await readAgain(opened);
    expect(now?.server).toMatchObject({ cover: "/media/cover/A-late.webp", version: 2 });
    expect(now?.photo).toBeUndefined();
    world.change({ status: "published" });
    expect(await readAgain(opened)).toBeNull();
  });

  it("shows a photo added on Manage, and still asks for the one that was not sent", async () => {
    backend({ cover_url: OLD, version: 5 });
    expect(await readAgain(onServer() as OnServer)).toMatchObject({
      photo: "chosen",
      server: { cover: OLD, version: 5 },
    });
  });
});
