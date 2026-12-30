import { File as NodeFile } from "node:buffer";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { useEffect } from "react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import type { ImageCropper } from "../components/common/ImageCropper";
import { sessionKeys } from "../features/auth/api";
import { EMPTY_VALUES, readDraft, writeDraft, type LocalDraft } from "../features/create/draft";
import { activityBody } from "../features/create/publish";
import { cutImage } from "../lib/photo";
import { draftView } from "../test/draft";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { CreateRoute } from "./CreateRoute";

// jsdom neither opens nor draws pictures: e2e/create-photo.spec.ts cuts real ones.
vi.mock("../lib/photo", async (original) => ({
  ...(await original<typeof import("../lib/photo")>()),
  cutImage: vi.fn(),
}));
vi.mock("../components/common/ImageCropper", () => ({
  ImageCropper: ({ label, onArea }: Parameters<typeof ImageCropper>[0]) => {
    useEffect(() => onArea({ x: 0, y: 0, width: 1600, height: 900 }), [onArea]);
    return <div role="group" aria-label={label} />;
  },
}));

const HOST = "fixture-host";
const OLD = "/media/cover/old.webp";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const FAILED = "The photo was not saved. Try again in a moment, or check your connection.";
const NOT_YET = "The activity is not published yet. You can also publish it without the photo.";
const AGAIN = "The photo you chose was not kept. Choose it again.";
/** A complete form, for tomorrow evening. */
const VALUES = {
  ...EMPTY_VALUES,
  title: "Friday doubles",
  category_id: "cat-sports",
  date: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
  start: "20:00",
  end: "22:00",
  area_id: "area-pj",
  venue: "Court One",
  venue_id: "venue-mine",
  address: "1 Jalan SS2",
};
const onServer = { id: "act-1", version: 1, slug: "AbCdE12345" };

function open(draft: LocalDraft | null = { values: VALUES }, over: object = {}) {
  if (draft) writeDraft(HOST, draft);
  let activity = {
    ...draftView(activityBody(VALUES, "venue-mine"), VALUES),
    id: "act-1",
    public_slug: "AbCdE12345",
    status: "draft",
    version: 1,
    cover_url: null as string | null,
    ...over,
  };
  const world = {
    /** What the photo's request is answered with. */
    status: 200,
    /** The host already has a booking at this time. */
    overlap: false,
    creates: 0,
    sent: 0,
    removed: 0,
    publishes: [] as object[],
    /** Reading the activity waits for this. */
    read: Promise.resolve(),
    /** The photo's answer waits for this. */
    answer: Promise.resolve(),
    /** The connection breaks after the photo was sent. */
    lost: false,
    /** What the host changes on Manage raises the version, as every photo does. */
    edit: (by: object) => (activity = { ...activity, ...by, version: activity.version + 1 }),
    get activity() {
      return activity;
    },
  };
  const refused = (status: number, code: string) =>
    HttpResponse.json({ error: { code, message: "x" } }, { status });
  server.use(
    http.get("*/api/v1/categories", () =>
      HttpResponse.json({
        items: [
          {
            id: "cat-sports",
            code: "sports",
            name: "Sports",
            icon: "trophy",
            asks_level: true,
            sort_order: 0,
          },
        ],
      }),
    ),
    http.get("*/api/v1/regions", () =>
      HttpResponse.json({
        items: [
          { id: "sgr", parent_id: null, level: "state", name: "Selangor", sort_order: 0 },
          { id: "area-pj", parent_id: "sgr", level: "area", name: "Petaling Jaya", sort_order: 0 },
        ],
      }),
    ),
    http.get("*/api/v1/venues", () => HttpResponse.json([])),
    http.get("*/api/v1/activity-tags", () => HttpResponse.json([])),
    http.get("*/api/v1/activities/act-1", async () => {
      await world.read;
      return HttpResponse.json(activity);
    }),
    http.post("*/api/v1/activities", () => {
      world.creates += 1;
      return HttpResponse.json(activity, { status: 201 });
    }),
    http.post("*/api/v1/activities/act-1/cover", async () => {
      world.sent += 1;
      await world.answer;
      if (world.lost) return HttpResponse.error();
      if (world.status !== 200) return refused(world.status, "X");
      const cover_url = `/media/cover/new-${world.sent}.webp`;
      activity = { ...activity, cover_url, version: activity.version + 1 };
      return HttpResponse.json({ cover_url, version: activity.version });
    }),
    http.delete("*/api/v1/activities/act-1/cover", () => {
      world.removed += 1;
      activity = { ...activity, cover_url: null, version: activity.version + 1 };
      return new HttpResponse(null, { status: 204 });
    }),
    http.post("*/api/v1/activities/act-1/publish", async ({ request }) => {
      const sent = (await request.json()) as { version: number };
      world.publishes.push(sent);
      if (world.overlap) return refused(409, "RSVP_TIME_CONFLICT");
      if (sent.version !== activity.version) return refused(409, "STALE_ACTIVITY_VERSION");
      activity = { ...activity, status: "published", version: activity.version + 1 };
      return HttpResponse.json(activity);
    }),
  );
  const router = createMemoryRouter(
    [
      { path: "/create", element: <CreateRoute /> },
      { path: "/a/:slug", element: <h1>Activity page</h1> },
    ],
    { initialEntries: ["/create"] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, {
    id: HOST,
    email_verified: true,
    username: "ada",
    display_name: "Ada",
    home_area_id: "area-pj",
    interests: [],
  });
  const view = renderWithProviders(<RouterProvider router={router} />, client);
  return { world, view, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

const part = () => screen.findByRole("region", { name: "Photo" });
const addresses = (within: Element) =>
  [...within.querySelectorAll("img")].map((image) => image.getAttribute("src"));

async function choose(user: User) {
  const input = (await part()).querySelector("input[type='file']") as HTMLInputElement;
  const photo = new File([JPEG], "court.jpg", { type: "image/jpeg" });
  fireEvent.change(input, { target: { files: [photo] } });
  const dialog = await screen.findByRole("dialog", { name: "Choose what shows" });
  await user.click(within(dialog).getByRole("button", { name: "Use this photo" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}
async function review(user: User) {
  await user.click(screen.getByRole("button", { name: "Publish" }));
  return screen.findByRole("dialog", { name: "Check before you publish" });
}
const press = (user: User, dialog: HTMLElement, name = "Publish activity") =>
  user.click(within(dialog).getByRole("button", { name }));
const published = () => screen.findByRole("heading", { name: "Activity page" });

describe("a photo on Create", () => {
  let made = 0;
  beforeEach(() => {
    made = 0;
    document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
    vi.stubGlobal("File", NodeFile);
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${(made += 1)}`);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.mocked(cutImage).mockImplementation(async () => new Blob([JPEG], { type: "image/jpeg" }));
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.mocked(cutImage).mockReset();
    localStorage.clear();
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it("shows in the preview and the check, and is sent only when the host publishes", async () => {
    const { world, user } = open();
    let release = () => {};
    world.answer = new Promise((done) => (release = done));
    await choose(user);
    // The file's own address, then the one of the part that was cut.
    expect(addresses(await part())).toEqual(["blob:2"]);
    const preview = screen.getByRole("complementary", { name: "How people will see it" });
    expect(addresses(preview)).toEqual(["blob:2"]);
    expect(world.sent + world.creates).toBe(0);
    const dialog = await review(user);
    expect(addresses(dialog)).toEqual(["blob:2"]);
    await press(user, dialog);
    expect(await within(dialog).findByRole("button", { name: "Sending the photo…" })).toBeVisible();
    expect(world.publishes).toEqual([]);
    release();
    await published();
    expect(world.publishes).toEqual([{ version: 2, host_plays: true }]);
    expect(localStorage.getItem(`gatherx.create.${HOST}`)).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:2");
  });

  it("says why it was not sent and that nothing is public, and can be tried again", async () => {
    const { world, user } = open();
    world.status = 429;
    await choose(user);
    const dialog = await review(user);
    await press(user, dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      `You changed photos too often. Wait up to an hour, then try again. ${NOT_YET}`,
    );
    world.status = 200;
    await press(user, dialog);
    await published();
    expect(world).toMatchObject({ creates: 1, sent: 2 });
  });

  it("is left out when the host says so, also when publishing fails after that", async () => {
    const { world, user } = open();
    world.status = 503;
    world.overlap = true;
    await choose(user);
    const dialog = await review(user);
    await press(user, dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${FAILED} ${NOT_YET}`);
    await press(user, dialog, "Publish without the photo");
    // The booking at the same time is said at the switch, as without a photo.
    const joining = await screen.findByRole("switch", { name: "I'm joining" });
    await waitFor(() => expect(joining).toHaveFocus());
    expect(addresses(await part())).toEqual([]);
    world.status = 200;
    world.overlap = false;
    await user.click(joining);
    await press(user, await review(user));
    await published();
    expect(world).toMatchObject({ creates: 1, sent: 1 });
    expect(world.activity.cover_url).toBeNull();
  });

  it("can be replaced after it failed, while the other fields are locked", async () => {
    const { world, user } = open();
    world.status = 422;
    await choose(user);
    const dialog = await review(user);
    await press(user, dialog);
    await within(dialog).findByRole("alert");
    await press(user, dialog, "Back to editing");
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(screen.getByLabelText("Activity name")).toBeDisabled();
    world.status = 200;
    await choose(user);
    expect(addresses(await part())).toEqual(["blob:4"]);
    await press(user, await review(user));
    await published();
    expect(world).toMatchObject({ creates: 1, sent: 2 });
  });

  it("is not kept over a reload: the text is, and the page says to choose it again", async () => {
    const first = open();
    await choose(first.user);
    expect(readDraft(HOST)).toMatchObject({ photo: "chosen", values: { title: "Friday doubles" } });
    expect(JSON.stringify(localStorage)).not.toContain("blob:");
    first.view.unmount();

    const { world, user } = open(null);
    expect(await screen.findByLabelText("Activity name")).toHaveValue("Friday doubles");
    expect(within(await part()).getByRole("status")).toHaveTextContent(AGAIN);
    const dialog = await review(user);
    expect(within(dialog).getByText(AGAIN)).toBeVisible();
    await press(user, dialog, "Back to editing");
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    await choose(user);
    expect(screen.queryByText(AGAIN)).not.toBeInTheDocument();
    await press(user, await review(user));
    await published();
    expect(world.sent).toBe(1);
  });

  it("needs no typing first, and the first letter does not forget it", async () => {
    const { user } = open(null);
    await screen.findByLabelText("Activity name");
    await choose(user);
    expect(readDraft(HOST)?.photo).toBe("chosen");
    await user.type(screen.getByLabelText("Activity name"), "Go");
    await waitFor(() => expect(readDraft(HOST)?.values.title).toBe("Go"));
    expect(readDraft(HOST)?.photo).toBe("chosen");
    await user.click(screen.getByRole("button", { name: "Start a new draft" }));
    expect(addresses(await part())).toEqual([]);
    expect(readDraft(HOST)).toBeNull();
  });

  it("goes with Remove photo, and nothing is sent", async () => {
    const { world, user } = open();
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(addresses(await part())).toEqual([]);
    expect(screen.getByRole("button", { name: "Add a photo" })).toHaveFocus();
    expect(readDraft(HOST)).not.toHaveProperty("photo");
    await press(user, await review(user));
    await published();
    expect(world).toMatchObject({ sent: 0, removed: 0 });
  });

  it("shows the photo a reopened draft has, with its newest version, and can take it away", async () => {
    const { world, user } = open(
      { values: VALUES, server: onServer },
      { cover_url: OLD, version: 7 },
    );
    await waitFor(async () => expect(addresses(await part())).toEqual([OLD]));
    expect(screen.queryByText(AGAIN)).not.toBeInTheDocument();
    expect(readDraft(HOST)?.server).toMatchObject({ version: 7, cover: OLD });
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(addresses(await part())).toEqual([]);
    expect(world.removed).toBe(0);
    await press(user, await review(user));
    await published();
    expect(world.removed).toBe(1);
    expect(world.publishes).toEqual([{ version: 8, host_plays: true }]);
  });

  it("finds the photo that arrived after its page was closed", async () => {
    open(
      {
        values: VALUES,
        photo: "chosen",
        server: { ...onServer, cover: OLD, unsure: { photo: "A", until: Date.now() } },
      },
      { cover_url: "/media/cover/arrived.webp", version: 2 },
    );
    await waitFor(async () =>
      expect(addresses(await part())).toEqual(["/media/cover/arrived.webp"]),
    );
    expect(screen.queryByText(AGAIN)).not.toBeInTheDocument();
  });

  it("keeps a photo that is chosen while the reopened draft is still being read", async () => {
    let release = () => {};
    const { world, user } = open(
      {
        values: VALUES,
        photo: "chosen",
        server: { ...onServer, unsure: { photo: "A", until: Date.now() } },
      },
      { cover_url: "/media/cover/arrived.webp", version: 2 },
    );
    world.read = new Promise((done) => (release = done));
    await choose(user);
    release();
    await waitFor(() =>
      expect(readDraft(HOST)?.server).toMatchObject({
        version: 2,
        cover: "/media/cover/arrived.webp",
      }),
    );
    expect(addresses(await part())).toEqual(["blob:2"]);
    await press(user, await review(user));
    await published();
    expect(world).toMatchObject({ creates: 0, sent: 1, publishes: [{ version: 3 }] });
    expect(world.activity.cover_url).toBe("/media/cover/new-1.webp");
  });

  it("keeps a removal that is made while the reopened draft is still being read", async () => {
    let release = () => {};
    const { world, user } = open(
      { values: VALUES, server: { ...onServer, cover: OLD } },
      { cover_url: OLD, version: 4 },
    );
    world.read = new Promise((done) => (release = done));
    await user.click(await screen.findByRole("button", { name: "Remove photo" }));
    release();
    await waitFor(() => expect(readDraft(HOST)?.server?.version).toBe(4));
    expect(readDraft(HOST)?.photo).toBe("removed");
    expect(addresses(await part())).toEqual([]);
  });

  it("without a connection the host is told at once, and nothing is locked", async () => {
    const { world, user } = open();
    await choose(user);
    const dialog = await review(user);
    onlineManager.setOnline(false);
    await press(user, dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Could not publish. Your draft is saved, so you can try again.",
    );
    expect(world.creates).toBe(0);
    expect(screen.queryByText(/This draft is saved on GatherX/)).not.toBeInTheDocument();
    onlineManager.setOnline(true);
    await press(user, dialog);
    await published();
    expect(world).toMatchObject({ creates: 1, sent: 1 });
  });

  it("is no longer called sending while the draft is read after a lost answer", async () => {
    const { world, user } = open();
    let release = () => {};
    await choose(user);
    const dialog = await review(user);
    world.lost = true;
    world.read = new Promise((done) => (release = done));
    await press(user, dialog);
    await waitFor(() => expect(world.sent).toBe(1));
    expect(await within(dialog).findByRole("button", { name: "Publishing…" })).toBeVisible();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    release();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${FAILED} ${NOT_YET}`);
  });
});

describe("a draft that was changed on Manage", () => {
  const CHANGED = "This activity just changed. Check the details and try again.";
  const EDIT = {
    title: "Saturday doubles",
    max_players: 12,
    fee_minor_units: 1250,
    payment_note: "Cash",
  };
  beforeEach(() => {
    document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
  });
  afterEach(() => {
    localStorage.clear();
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });
  const reopened = (over: object = {}) => open({ values: VALUES, server: onServer }, over);

  it("shows what it says now when the page opens, and publishes that", async () => {
    const { world, user } = reopened({ ...EDIT, version: 2 });
    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED);
    expect(screen.getByLabelText("Activity name")).toHaveValue("Saturday doubles");
    expect(readDraft(HOST)).toMatchObject({
      values: { title: "Saturday doubles", host_plays: true },
      server: { version: 2 },
    });
    const dialog = await review(user);
    expect(within(dialog).getByText("Saturday doubles")).toBeVisible();
    expect(within(dialog).getByText(/12\.50 · Cash$/)).toBeVisible();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(CHANGED);
    await press(user, dialog);
    await published();
    expect(world.publishes).toEqual([{ version: 2, host_plays: true }]);
  });

  it("is not published before the host has seen it, and I'm joining stays as chosen", async () => {
    const { world, user } = reopened();
    await user.click(await screen.findByRole("switch", { name: "I'm joining" }));
    const dialog = await review(user);
    expect(within(dialog).getByText("Friday doubles")).toBeVisible();
    world.edit(EDIT);
    await press(user, dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(CHANGED);
    expect(within(dialog).getByText("Saturday doubles")).toBeVisible();
    expect(within(dialog).queryByText("Friday doubles")).not.toBeInTheDocument();
    expect(within(dialog).getByText("You host without taking a spot.")).toBeVisible();
    expect(world.publishes).toEqual([]);
    await press(user, dialog);
    await published();
    expect(world.publishes).toEqual([{ version: 2, host_plays: false }]);
  });

  it("is not published by a press from before the opened draft was read", async () => {
    // jsdom has no locks. With them the press waits for the read, and finds the draft already taken over.
    let line: Promise<unknown> = Promise.resolve();
    const request = (_: string, run: () => Promise<unknown>) => (line = line.then(run, run));
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
    onTestFinished(() => void Reflect.deleteProperty(navigator, "locks"));
    let release = () => {};
    const { world, user } = reopened({ ...EDIT, version: 2 });
    world.read = new Promise((done) => (release = done));
    await screen.findByLabelText("Activity name");
    const dialog = await review(user);
    expect(within(dialog).getByText("Friday doubles")).toBeVisible();
    await press(user, dialog);
    release();
    expect(await within(dialog).findByText("Saturday doubles")).toBeVisible();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(CHANGED);
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Publish activity" })).toBeEnabled(),
    );
    expect(world.publishes).toEqual([]);
    expect(world.activity.status).toBe("draft");
  });

  it("says nothing when only the photo is another one, or the server has tidied the texts", async () => {
    const typed = { ...VALUES, title: " Friday doubles  ", payment_note: "Cash" };
    const { world, user } = open(
      { values: typed, server: onServer },
      { cover_url: OLD, version: 3 },
    );
    await waitFor(() => expect(readDraft(HOST)?.server?.version).toBe(3));
    const dialog = await review(user);
    world.edit({ cover_url: "/media/cover/newer.webp" });
    const said: boolean[] = [];
    const watch = new MutationObserver(() => said.push(Boolean(screen.queryByText(CHANGED))));
    watch.observe(document.body, { childList: true, subtree: true });
    await press(user, dialog);
    await published();
    watch.disconnect();
    expect(said).not.toContain(true);
    expect(world.publishes).toEqual([{ version: 4, host_plays: true }]);
  });
});
