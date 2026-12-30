import { File as NodeFile } from "node:buffer";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { useEffect } from "react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import type { ImageCropper } from "../components/common/ImageCropper";
import { sessionKeys } from "../features/auth/api";
import { ACTIVITY_PHOTO, cutImage, type PhotoArea } from "../lib/photo";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { ManageActivityRoute } from "./ManageActivityRoute";

type Listener = (event: { type: string; activityId?: string }) => void;
const listeners = new Set<Listener>();
vi.mock("../features/realtime/socket", () => ({
  subscribeRealtime: (_client: unknown, _account: string, listener: Listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));

// jsdom neither opens nor draws pictures: e2e/activity-photo.spec.ts cuts real ones.
vi.mock("../lib/photo", async (original) => ({
  ...(await original<typeof import("../lib/photo")>()),
  cutImage: vi.fn(),
}));
const MIDDLE: PhotoArea = { x: 0, y: 300, width: 3200, height: 1800 };
const MOVED: PhotoArea = { ...MIDDLE, y: 420 };
/** The cropper as the dialog sees it: it names a part at once and another one when it is moved. */
vi.mock("../components/common/ImageCropper", () => ({
  ImageCropper: ({ image, label, onArea, onUnreadable }: Parameters<typeof ImageCropper>[0]) => {
    useEffect(() => onArea(MIDDLE), [onArea]);
    return (
      <div role="group" aria-label={label} data-image={image}>
        <button onClick={() => onArea(MOVED)}>move the photo</button>
        <button onClick={onUnreadable}>it cannot be opened</button>
      </div>
    );
  },
}));

/** The dialog's code comes on demand: `offline` is a download that fails. */
const download = vi.hoisted(() => ({ offline: false }));
vi.mock("../features/photo/components/CropDialog", async (original) => {
  const { CropDialog } = await original<typeof import("../features/photo/components/CropDialog")>();
  return {
    get CropDialog() {
      if (download.offline) throw new TypeError("Failed to fetch dynamically imported module");
      return CropDialog;
    },
  };
});

const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const TITLE = "Friday badminton";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const photo = (name = "court.jpg") => new File([JPEG], name, { type: "image/jpeg" });
/** What is cut from it. */
const cut = () => new Blob([JPEG.subarray(0, 8)], { type: "image/jpeg" });
const OLD = "/media/cover/old.webp";

/** A backend that keeps one activity: a photo raises its version, and an old version is refused. */
function open(over: object = {}, search = "") {
  let activity = {
    id: "act-1",
    public_slug: "Manage0012",
    organiser_id: "host",
    title: TITLE,
    description: "",
    category_id: "cat-sports",
    status: "published",
    visibility: "public",
    version: 3,
    cover_url: null as string | null,
    starts_at: inHours(48),
    ends_at: inHours(50),
    min_players: 6,
    max_players: 10,
    waitlist_capacity: 3,
    confirmed_count: 8,
    level: "all_levels",
    fee_minor_units: 0,
    payment_note: null,
    meeting_point: null,
    tags: [],
    venue: { id: "v", area_id: "pj", name: "Hall", address: "1 Jalan SS2" },
    viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: null },
    ...over,
  };
  const world = {
    /** What the photo's requests answer with; 0 is no answer at all. */
    status: 200,
    /** The answer to a change, which the server has made by then, waits for this. */
    answer: Promise.resolve(),
    /** Reading the activity waits for this. */
    read: Promise.resolve(),
    /** Whether it can be read at all. */
    readable: true,
    /** The size of each photo that arrived. */
    uploads: [] as number[],
    aborted: 0,
    removals: 0,
    patches: [] as Record<string, unknown>[],
    /** Another device changes the activity. */
    change: (by: object) => (activity = { ...activity, ...by, version: activity.version + 1 }),
    get activity() {
      return activity;
    },
  };
  const refusal = () =>
    world.status === 0
      ? HttpResponse.error()
      : HttpResponse.json({ error: { code: "X", message: "x" } }, { status: world.status });
  server.use(
    http.get("*/api/v1/categories", () =>
      HttpResponse.json({
        items: [
          { id: "cat-sports", code: "sports", name: "Sports", icon: "trophy", sort_order: 0 },
        ],
      }),
    ),
    http.get("*/api/v1/regions", () =>
      HttpResponse.json({
        items: [
          { id: "sgr", parent_id: null, level: "state", name: "Selangor", sort_order: 0 },
          { id: "pj", parent_id: "sgr", level: "area", name: "Petaling Jaya", sort_order: 0 },
        ],
      }),
    ),
    http.get("*/api/v1/venues", () => HttpResponse.json([])),
    http.get("*/api/v1/activity-tags", () => HttpResponse.json([])),
    http.get("*/api/v1/activities/act-1/risk", () => HttpResponse.json({ warning: null })),
    http.get("*/api/v1/activities/act-1/attendance", () => HttpResponse.json({}, { status: 503 })),
    http.get("*/api/v1/activities/Manage0012", async () => {
      await world.read;
      if (!world.readable) return HttpResponse.json({}, { status: 503 });
      return HttpResponse.json(activity);
    }),
    http.patch("*/api/v1/activities/act-1", async ({ request }) => {
      const patch = (await request.json()) as { version: number };
      world.patches.push(patch);
      if (patch.version !== activity.version)
        return HttpResponse.json(
          { error: { code: "STALE_ACTIVITY_VERSION", message: "x" } },
          { status: 409 },
        );
      const saved = world.change(patch);
      await world.answer;
      return HttpResponse.json(saved);
    }),
    http.post("*/api/v1/activities/act-1/cover", async ({ request }) => {
      // The photo is saved whatever the version is: only Create names one.
      expect(new URL(request.url).search).toBe("");
      world.uploads.push(((await request.clone().formData()).get("file") as File).size);
      request.signal.addEventListener("abort", () => (world.aborted += 1));
      const done = world.status === 200;
      if (done) world.change({ cover_url: `/media/cover/new-${world.uploads.length}.webp` });
      const { cover_url, version } = activity;
      await world.answer;
      return done ? HttpResponse.json({ cover_url, version }) : refusal();
    }),
    http.delete("*/api/v1/activities/act-1/cover", async () => {
      world.removals += 1;
      const done = world.status === 200;
      if (done && activity.cover_url) world.change({ cover_url: null });
      await world.answer;
      return done ? new HttpResponse(null, { status: 204 }) : refusal();
    }),
  );
  const router = createMemoryRouter(
    [{ path: "/a/:slug/manage", element: <ManageActivityRoute /> }],
    { initialEntries: [`/a/Manage0012/manage${search}`] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, { id: "host" });
  renderWithProviders(<RouterProvider router={router} />, client);
  return { world, client, user: userEvent.setup() };
}

/** The server says that the activity has changed. */
const tell = () =>
  act(() => listeners.forEach((hear) => hear({ type: "activity.updated", activityId: "act-1" })));

/** Something that ends when the test says so. */
function gate() {
  let release = () => {};
  return { closed: new Promise<void>((done) => (release = done)), release: () => release() };
}

const part = () => screen.findByRole("region", { name: "Photo" });
const button = (name: string) => screen.getByRole("button", { name });
const shown = () => document.querySelector("img[src^='/media/cover/']")?.getAttribute("src");
const dialog = () => screen.findByRole("dialog", { name: "Choose what shows" });
/** Chooses a file, as after the button and the system's own window. */
async function choose(file: File) {
  const input = (await part()).querySelector("input[type='file']") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

describe("the activity's photo on the manage page", () => {
  beforeEach(() => {
    document.cookie = "__Host-gatherx-csrf=test-csrf-token; Path=/; Secure";
    // Node's fetch puts a form's file in the global File, and sends nothing of jsdom's.
    vi.stubGlobal("File", NodeFile);
    vi.spyOn(URL, "createObjectURL").mockImplementation((file) => `blob:${(file as File).name}`);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.mocked(cutImage).mockImplementation(async () => cut());
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    download.offline = false;
    listeners.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.mocked(cutImage).mockReset();
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  describe.each([
    ["is added", null],
    ["is replaced", OLD],
  ])("while the photo %s", (_, cover_url) => {
    it("keeps what the host has typed, and saves it afterwards", async () => {
      const { world, user } = open({ cover_url });
      const title = await screen.findByRole("textbox", { name: "Activity name" });
      await user.type(title, " at eight");
      await choose(photo());
      await user.click(within(await dialog()).getByRole("button", { name: "Save photo" }));
      expect(await screen.findByText("Photo saved.")).toBeVisible();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

      expect(shown()).toBe("/media/cover/new-1.webp");
      expect(title).toHaveValue(`${TITLE} at eight`);
      // The new version is only the photo's, so nothing asks the host to look at the activity again.
      expect(screen.queryByText(/The activity changed/)).not.toBeInTheDocument();
      await user.click(button("Save changes"));
      expect(await screen.findByText("Activity updated.")).toBeVisible();
      expect(world.patches).toEqual([{ version: 4, title: `${TITLE} at eight` }]);
      expect(world.activity).toMatchObject({
        title: `${TITLE} at eight`,
        cover_url: "/media/cover/new-1.webp",
        version: 5,
      });
    });
  });

  it("keeps what the host has typed when the photo is removed, and saves it afterwards", async () => {
    const { world, user } = open({ cover_url: OLD });
    const title = await screen.findByRole("textbox", { name: "Activity name" });
    await user.type(title, " at eight");
    const answer = gate();
    world.answer = answer.closed;
    await user.click(button("Remove photo"));
    // Before the start it can be added again, so nothing is asked.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Saved now, the details would still name the version from before.
    expect(button("Save changes")).toBeDisabled();
    expect(button("Replace photo")).toBeDisabled();
    await user.click(button("Remove photo"));
    act(answer.release);
    expect(await screen.findByText("Photo removed.")).toBeVisible();
    await waitFor(() => expect(button("Add a photo")).toHaveFocus());
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
    expect(world.removals).toBe(1);
    expect(shown()).toBeUndefined();

    expect(title).toHaveValue(`${TITLE} at eight`);
    await user.click(button("Save changes"));
    expect(await screen.findByText("Activity updated.")).toBeVisible();
    expect(world.patches).toEqual([{ version: 4, title: `${TITLE} at eight` }]);
  });

  describe.each(["saved", "removed"] as const)("once the photo was %s", (done) => {
    const TYPED = `${TITLE} at eight`;
    /** Opens the page and types, and then changes the photo when the test says so. */
    async function typed() {
      const { world, client, user } = open({ cover_url: OLD });
      const title = await screen.findByRole("textbox", { name: "Activity name" });
      await user.type(title, " at eight");
      const press = async () => {
        if (done === "removed") return user.click(button("Remove photo"));
        await choose(photo());
        await user.click(within(await dialog()).getByRole("button", { name: "Save photo" }));
      };
      const change = async () => {
        await press();
        expect(await screen.findByText(`Photo ${done}.`)).toBeVisible();
        await waitFor(() => expect(button("Save changes")).toBeEnabled());
      };
      return { world, client, user, title, press, change };
    }
    const warning = () => screen.queryByText(/The activity changed/);

    it("saves what the host has typed, also when the activity cannot be read again", async () => {
      const { world, user, title, change } = await typed();
      world.readable = false;
      await change();
      expect(warning()).not.toBeInTheDocument();
      await user.click(button("Save changes"));
      expect(await screen.findByText("Activity updated.")).toBeVisible();
      expect(warning()).not.toBeInTheDocument();
      expect(title).toHaveValue(TYPED);
      expect(world.patches).toEqual([{ version: 4, title: TYPED }]);
      expect(world.activity).toMatchObject({ title: TYPED, version: 5 });
    });

    it("does not make the host wait until the activity was read again", async () => {
      const { world, user, change } = await typed();
      const reading = gate();
      world.read = reading.closed;
      await change();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await user.click(button("Save changes"));
      expect(await screen.findByText("Activity updated.")).toBeVisible();
      expect(world.patches).toEqual([{ version: 4, title: TYPED }]);
      act(reading.release);
    });

    it("counts the change once when the page has read it before the answer comes", async () => {
      const { world, user, press } = await typed();
      const answer = gate();
      world.answer = answer.closed;
      await press();
      await waitFor(() => expect(world.activity.version).toBe(4));
      tell();
      await waitFor(() =>
        expect(shown()).toBe(done === "saved" ? "/media/cover/new-1.webp" : undefined),
      );
      world.readable = false;
      act(answer.release);
      expect(await screen.findByText(`Photo ${done}.`)).toBeVisible();
      await waitFor(() => expect(button("Save changes")).toBeEnabled());
      await user.click(button("Save changes"));
      expect(await screen.findByText("Activity updated.")).toBeVisible();
      expect(world.patches).toEqual([{ version: 4, title: TYPED }]);
    });

    it.each(["before", "after"])(
      "still warns when somebody else changed the activity %s it, and keeps the text",
      async (when) => {
        const { world, client, user, title, change } = await typed();
        world.readable = false;
        if (when === "before") world.change({ meeting_point: "Gate B" });
        await change();
        if (when === "after") world.change({ meeting_point: "Gate B" });
        await user.click(button("Save changes"));
        await waitFor(() => expect(warning()).toBeVisible());
        expect(world.activity).toMatchObject({ title: TITLE, meeting_point: "Gate B", version: 5 });
        // Nothing newer has arrived yet, so there is nothing to look at and the warning stays.
        await user.click(button("Review latest version"));
        await waitFor(() => expect(client.isFetching()).toBe(0));
        expect(warning()).toBeVisible();
        expect(button("Save changes")).toBeDisabled();

        world.readable = true;
        await user.click(button("Review latest version"));
        await waitFor(() => expect(client.isFetching()).toBe(0));
        await user.click(button("Review latest version"));
        expect(warning()).not.toBeInTheDocument();
        expect(screen.getByLabelText("Meeting point")).toHaveValue("Gate B");
        expect(title).toHaveValue(TYPED);
        await user.click(button("Save changes"));
        expect(await screen.findByText("Activity updated.")).toBeVisible();
        expect(world.patches.at(-1)).toEqual({ version: 5, title: TYPED });
      },
    );
  });

  it("knows the version after each change while the activity cannot be read", async () => {
    const { world, user } = open({ cover_url: OLD });
    const title = await screen.findByRole("textbox", { name: "Activity name" });
    world.readable = false;
    const save = async () => {
      await user.type(title, "!");
      const saves = world.patches.length;
      await waitFor(() => expect(button("Save changes")).toBeEnabled());
      await user.click(button("Save changes"));
      await waitFor(() => expect(world.patches).toHaveLength(saves + 1));
      await waitFor(() => expect(title).toBeEnabled());
    };
    await user.click(button("Remove photo"));
    await save();
    await choose(photo());
    await user.click(within(await dialog()).getByRole("button", { name: "Save photo" }));
    await waitFor(() => expect(shown()).toBe("/media/cover/new-1.webp"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await save();
    await user.click(button("Remove photo"));
    await save();
    expect(world.patches.map(({ version }) => version)).toEqual([4, 6, 8]);
    expect(world.activity).toMatchObject({ title: `${TITLE}!!!`, cover_url: null, version: 9 });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${TITLE}!!!`);
    expect(screen.queryByText(/The activity changed/)).not.toBeInTheDocument();
  });

  it("keeps a newer activity that was read before a save was answered", async () => {
    const { world, user } = open();
    await user.type(await screen.findByRole("textbox", { name: "Activity name" }), "!");
    const answer = gate();
    world.answer = answer.closed;
    await user.click(button("Save changes"));
    await waitFor(() => expect(world.activity.version).toBe(4));
    world.change({ meeting_point: "Gate B" });
    tell();
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${TITLE}!`),
    );
    world.readable = false;
    act(answer.release);
    expect(await screen.findByText("Activity updated.")).toBeVisible();
    expect(await screen.findByText(/The activity changed/)).toBeVisible();
  });

  it("still asks to look again when somebody changed the details meanwhile", async () => {
    const { world, user } = open();
    const title = await screen.findByRole("textbox", { name: "Activity name" });
    await user.type(title, " at eight");
    world.change({ meeting_point: "Gate B" });
    await choose(photo());
    await user.click(within(await dialog()).getByRole("button", { name: "Save photo" }));
    expect(await screen.findByText(/The activity changed/)).toBeVisible();
    await waitFor(() => expect(button("Save changes")).toBeDisabled());
    await user.click(button("Review latest version"));
    expect(screen.getByLabelText("Meeting point")).toHaveValue("Gate B");
    expect(title).toHaveValue(`${TITLE} at eight`);
    await user.click(button("Save changes"));
    expect(await screen.findByText("Activity updated.")).toBeVisible();
    expect(world.patches).toEqual([{ version: 5, title: `${TITLE} at eight` }]);
  });

  it("can still save after another device changed the photo at the same moment", async () => {
    const { world, user } = open();
    await user.type(await screen.findByRole("textbox", { name: "Activity name" }), "!");
    world.change({ cover_url: OLD });
    await user.click(button("Save changes"));
    await user.click(await screen.findByRole("button", { name: "Review latest version" }));
    await user.click(button("Save changes"));
    expect(await screen.findByText("Activity updated.")).toBeVisible();
    expect(world.activity).toMatchObject({ title: `${TITLE}!`, cover_url: OLD });
  });

  it("keeps the photo when the server answers 503, and saves the same part on the next try", async () => {
    const { world, user } = open();
    world.status = 503;
    await choose(photo());
    const crop = await dialog();
    await user.click(within(crop).getByRole("button", { name: "move the photo" }));
    const save = within(crop).getByRole("button", { name: "Save photo" });
    await user.click(save);
    expect(await within(crop).findByRole("alert")).toHaveTextContent(
      "The photo was not saved. Try again in a moment, or check your connection.",
    );
    expect(within(crop).getByRole("group")).toHaveAttribute("data-image", "blob:court.jpg");
    expect(save).toHaveFocus();
    expect(screen.queryByText("Photo saved.")).not.toBeInTheDocument();

    world.status = 200;
    const [cutting, answer] = [gate(), gate()];
    vi.mocked(cutImage).mockImplementationOnce(async () => {
      await cutting.closed;
      return cut();
    });
    world.answer = answer.closed;
    await user.click(save);
    // From the press on the old message is gone, and a second press sends nothing.
    expect(within(crop).queryByRole("alert")).not.toBeInTheDocument();
    expect(save).toHaveAttribute("aria-busy", "true");
    await user.click(save);
    act(cutting.release);
    await waitFor(() => expect(world.uploads).toEqual([8, 8]));
    expect(within(crop).queryByRole("alert")).not.toBeInTheDocument();
    await user.click(save);
    act(answer.release);
    expect(await screen.findByText("Photo saved.")).toBeVisible();
    await waitFor(() => expect(crop).not.toBeInTheDocument());
    expect(world.uploads).toHaveLength(2);
    const same = ["blob:court.jpg", MOVED, ACTIVITY_PHOTO, "image/jpeg"];
    expect(vi.mocked(cutImage).mock.calls).toEqual([same, same]);
    expect(shown()).toBe("/media/cover/new-2.webp");
    await waitFor(() => expect(button("Replace photo")).toHaveFocus());
  });

  it.each([
    [0, "The photo was not saved. Try again in a moment, or check your connection."],
    [413, "This photo cannot be used. Choose another one."],
    [415, "This photo cannot be used. Choose another one."],
    [422, "This photo cannot be used. Choose another one."],
    [429, "You changed photos too often. Wait up to an hour, then try again."],
  ])("says what to do when the server answers %i, and keeps the photo", async (status, words) => {
    const { world, user } = open();
    world.status = status;
    await choose(photo());
    const crop = await dialog();
    await user.click(within(crop).getByRole("button", { name: "Save photo" }));
    expect(await within(crop).findByRole("alert")).toHaveTextContent(words);
    await user.click(within(crop).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(crop).not.toBeInTheDocument());
    // The message went with the photo it was about.
    expect(screen.queryByText(words)).not.toBeInTheDocument();
  });

  it.each([
    ["has started", { starts_at: inHours(-1), ends_at: inHours(1) }],
    ["was cancelled", { status: "cancelled" }],
  ])("still says why when the activity %s and the Edit tab goes away", async (_, change) => {
    const { world, user } = open();
    await choose(photo());
    const crop = await dialog();
    world.status = 409;
    world.change(change);
    await user.click(within(crop).getByRole("button", { name: "Save photo" }));
    const words =
      "The activity has started or was cancelled, so its photo can no longer be changed.";
    expect(await screen.findByText(words)).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: "Edit" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getAllByText(words)).toHaveLength(1);
  });

  it("closes the dialog when it is too late, also while the page does not know that yet", async () => {
    const { world, user } = open();
    world.status = 409;
    await choose(photo());
    const crop = await dialog();
    await user.click(within(crop).getByRole("button", { name: "Save photo" }));
    expect(await screen.findByText(/^The activity has started or was cancelled/)).toBeVisible();
    await waitFor(() => expect(crop).not.toBeInTheDocument());
    expect(screen.getByRole("tab", { name: "Edit" })).toBeVisible();
    expect(screen.getAllByText(/^The activity has started or was cancelled/)).toHaveLength(1);
  });

  it("still says that a photo was not saved when the dialog has gone meanwhile", async () => {
    const { world, user } = open();
    const answer = gate();
    world.answer = answer.closed;
    world.status = 503;
    await choose(photo());
    const crop = await dialog();
    await user.click(within(crop).getByRole("button", { name: "Save photo" }));
    await waitFor(() => expect(world.uploads).toHaveLength(1));
    // Cancelled on another device.
    world.change({ status: "cancelled" });
    tell();
    await waitFor(() => expect(crop).not.toBeInTheDocument());
    answer.release();
    expect(await screen.findByText(/^The photo was not saved\./)).toBeVisible();
  });

  it("still says that a photo was not removed when the host has opened another tab", async () => {
    const { world, user } = open({ cover_url: OLD });
    const answer = gate();
    world.answer = answer.closed;
    world.status = 503;
    await part();
    await user.click(button("Remove photo"));
    await waitFor(() => expect(world.removals).toBe(1));
    await user.click(screen.getByRole("tab", { name: "RSVPs" }));
    expect(screen.queryByRole("region", { name: "Photo" })).not.toBeInTheDocument();
    answer.release();
    expect(await screen.findByText(/^The photo was not removed\./)).toBeVisible();
  });

  it.each([200, 503])(
    "says nothing to the next account when the server answers %i",
    async (status) => {
      const { world, client, user } = open({ cover_url: OLD });
      const answer = gate();
      world.answer = answer.closed;
      world.status = status;
      await part();
      await user.click(button("Remove photo"));
      await waitFor(() => expect(world.removals).toBe(1));
      act(() => client.setQueryData(sessionKeys.session, { id: "somebody else" }));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Photo" })).toBeNull());
      answer.release();
      await waitFor(() => expect(client.isMutating()).toBe(0));
      expect(screen.queryByText(/^(Photo removed|The photo was not removed)\./)).toBeNull();
    },
  );

  it("says at once that there is no connection, and does not send the photo later by itself", async () => {
    const { world, user } = open();
    world.status = 0;
    await choose(photo());
    const crop = await dialog();
    act(() => onlineManager.setOnline(false));
    await user.click(within(crop).getByRole("button", { name: "Save photo" }));
    expect(await within(crop).findByRole("alert")).toHaveTextContent(
      "The photo was not saved. Try again in a moment, or check your connection.",
    );
    const tried = world.uploads.length;
    world.status = 200;
    act(() => onlineManager.setOnline(true));
    await user.click(within(crop).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(crop).not.toBeInTheDocument());
    expect(world.uploads).toHaveLength(tried);
    expect(world.activity.cover_url).toBeNull();
  });

  it.each([
    [
      "an iPhone's HEIC photo",
      () =>
        new File([new Uint8Array([0, 0, 0, 24]), "ftypheic0000"], "IMG_1.HEIC", {
          type: "image/heic",
        }),
      "This file cannot be used. Choose a JPEG, PNG or WebP photo. HEIC photos from an iPhone do not work here.",
    ],
    [
      "a photo of more than 20 MB",
      () => Object.defineProperty(photo(), "size", { value: 20 * 1024 ** 2 + 1 }),
      "This photo is larger than 20 MB. Choose a smaller one.",
    ],
  ])("refuses %s at once, and forgets it with the next one", async (_, file, words) => {
    const { world } = open();
    await choose(file());
    expect(await within(await part()).findByRole("alert")).toHaveTextContent(words);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await choose(Object.defineProperty(photo("next.jpg"), "size", { value: 20 * 1024 ** 2 }));
    expect(await dialog()).toBeVisible();
    expect(screen.queryByText(words)).not.toBeInTheDocument();
    expect(world.uploads).toEqual([]);
  });

  it.each([
    ["the browser cannot open it", () => undefined],
    ["it cannot be cut", () => vi.mocked(cutImage).mockRejectedValueOnce(new Error("no memory"))],
  ])("asks for another photo when %s", async (reason, prepare) => {
    prepare();
    const { world, user } = open();
    await choose(photo());
    const crop = await dialog();
    const name = reason.startsWith("the browser") ? "it cannot be opened" : "Save photo";
    await user.click(within(crop).getByRole("button", { name }));
    expect(await within(await part()).findByRole("alert")).toHaveTextContent(
      "This photo cannot be used. Choose another one.",
    );
    expect(crop).not.toBeInTheDocument();
    expect(world.uploads).toEqual([]);
  });

  it("keeps what the host has typed when the dialog cannot be downloaded", async () => {
    const { user } = open();
    const title = await screen.findByRole("textbox", { name: "Activity name" });
    await user.type(title, " at eight");
    download.offline = true;
    await choose(photo());
    expect(await within(await part()).findByRole("alert")).toHaveTextContent(
      "The photo could not be opened. Check your connection, then choose it again.",
    );
    expect(title).toHaveValue(`${TITLE} at eight`);
    download.offline = false;
    await choose(photo());
    expect(await dialog()).toBeVisible();
    expect(screen.queryByText(/The photo could not be opened/)).not.toBeInTheDocument();
  });

  it("stops an upload that takes too long, and shows a photo that was saved all the same", async () => {
    const { world, user } = open();
    const answer = gate();
    world.answer = answer.closed;
    await choose(photo());
    const crop = await dialog();
    await user.click(within(crop).getByRole("button", { name: "Save photo" }));
    // The server has it already. Only its answer never comes.
    await waitFor(() => expect(world.activity.cover_url).toBe("/media/cover/new-1.webp"));
    await user.click(within(crop).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(crop).not.toBeInTheDocument());
    await waitFor(() => expect(world.aborted).toBe(1));
    await waitFor(() => expect(shown()).toBe("/media/cover/new-1.webp"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(button("Replace photo")).toBeEnabled();
    act(answer.release);
  });

  it("sends nothing when the host gives up while the photo is being cut", async () => {
    const cutting = gate();
    vi.mocked(cutImage).mockImplementationOnce(async () => {
      await cutting.closed;
      return cut();
    });
    const { world, user } = open({ cover_url: OLD });
    await choose(photo());
    const crop = await dialog();
    await user.click(within(crop).getByRole("button", { name: "Save photo" }));
    await user.click(within(crop).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(crop).not.toBeInTheDocument());
    await act(async () => cutting.release());
    // A request that comes after it: by then a photo would have arrived.
    await user.click(button("Remove photo"));
    expect(await screen.findByText("Photo removed.")).toBeVisible();
    expect(world.uploads).toEqual([]);
  });

  it("says that a photo was not removed, and leaves it", async () => {
    const { world, user } = open({ cover_url: OLD });
    world.status = 503;
    await part();
    await user.click(button("Remove photo"));
    expect(await within(await part()).findByRole("alert")).toHaveTextContent(
      "The photo was not removed. Try again in a moment, or check your connection.",
    );
    expect(shown()).toBe(OLD);
    world.status = 200;
    await user.click(button("Remove photo"));
    expect(await screen.findByText("Photo removed.")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["has started", { starts_at: inHours(-1), ends_at: inHours(1) }],
    ["is over", { status: "completed", starts_at: inHours(-60), ends_at: inHours(-58) }],
  ])("only removes the photo of an activity that %s, and asks first", async (_, over) => {
    const { world, user } = open({ cover_url: OLD, ...over });
    await user.click(await screen.findByRole("button", { name: "Remove photo" }));
    expect(screen.queryByRole("region", { name: "Photo" })).not.toBeInTheDocument();
    const question = await screen.findByRole("dialog", { name: "Remove this photo?" });
    expect(question).toHaveAccessibleDescription(/you cannot add another photo/);
    await user.click(within(question).getByRole("button", { name: "Keep photo" }));
    await waitFor(() => expect(question).not.toBeInTheDocument());
    expect(world.removals).toBe(0);

    await user.click(button("Remove photo"));
    world.status = 503;
    const again = await screen.findByRole("dialog", { name: "Remove this photo?" });
    await user.click(within(again).getByRole("button", { name: "Remove photo" }));
    expect(await within(again).findByRole("alert")).toHaveTextContent("was not removed");
    world.status = 200;
    await user.click(within(again).getByRole("button", { name: "Remove photo" }));
    expect(await screen.findByText("Photo removed.")).toBeVisible();
    await waitFor(() => expect(again).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
    expect(world.activity.cover_url).toBeNull();
  });

  it("has nothing about a photo after the start when there is none", async () => {
    open({ starts_at: inHours(-1), ends_at: inHours(1) });
    expect(await screen.findByRole("button", { name: "Cancel activity" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
  });
});
