import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { activity, MEMBER, mockBackend, VISITOR, type World } from "./activity-mock";
import { waitForFiniteAnimations } from "./animations";
import { savedPlaces, tagCatalogue } from "./create-form";
import { expectNoCspViolations, useProductionCsp } from "./production-csp";
import { expectBackCloses, gotoFromOutside } from "./back";

// An activity's photo (ADR 0031, ui-spec 7.2): chosen, cut and sent on Manage, then shown on the
// card, the panel and the activity page. The browser really cuts it here; jsdom cannot.
const HOST: World = { role: "host", actions: ["manage"], rsvpStatus: "confirmed", version: 3 };
const ID = activity(VISITOR).id;
const PAGE = "/a/Game1abcde";
const MANAGE = `${PAGE}/manage`;
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1440, height: 900 };
const FAILED = "The photo was not saved. Try again in a moment, or check your connection.";

/** Photos that hosts could choose. They are drawn, so none is kept in the repository. */
const PICTURES: Record<string, string> = {
  white: `<rect width="16" height="9" fill="white"/>`,
  busy: `<pattern id="p" width="0.5" height="0.5" patternUnits="userSpaceOnUse"><rect width="0.5" height="0.5" fill="white"/><rect width="0.25" height="0.25" fill="black"/><rect x="0.25" y="0.25" width="0.25" height="0.25" fill="red"/></pattern><rect width="16" height="9" fill="url(#p)"/>`,
};
const picture = (name: string) => `/media/cover/${name}.webp`;

const part = (page: Page) => page.getByRole("region", { name: "Photo", exact: true });
const crop = (page: Page) => page.getByRole("dialog", { name: "Choose what shows" });
const area = (page: Page) => crop(page).getByRole("group", { name: /arrow keys/ });
const save = (page: Page) => crop(page).getByRole("button", { name: "Save photo" });
const cover = (page: Page) => page.locator("header:has(h1)");
/** Photos on the page. The one in the crop dialog is a file of the browser and has another address. */
const photos = (place: Page | Locator) => place.locator('img[src^="/media/cover/"]');
const drawing = (place: Page | Locator) => place.locator("[data-placeholder] path").first();

/** The photo in a form that was sent. */
function fileIn(form: Buffer | null): Buffer {
  if (!form) throw new Error("No form was sent");
  return form.subarray(form.indexOf("\r\n\r\n") + 4, form.lastIndexOf("\r\n--"));
}

/** A server that keeps one activity with its photo, and refuses a change of an old version. */
async function serve(page: Page, world: World) {
  const seen = {
    /** What the photo's requests are answered with; 0 is a connection that breaks. */
    status: 200,
    sent: [] as Buffer[],
    removed: 0,
    patches: [] as { version: number; title?: string }[],
  };
  const saved = (cover: string | null) =>
    Object.assign(world, { cover, version: (world.version ?? 1) + 1 });
  await mockBackend(page, world);
  await savedPlaces(page, [activity(world).venue]);
  await tagCatalogue(page);
  await page.route("**/media/cover/*", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1)?.replace(".webp", "");
    const sent = /^sent-(\d+)$/.exec(name ?? "");
    if (sent) return route.fulfill({ contentType: "image/jpeg", body: seen.sent[+sent[1]! - 1] });
    const drawn = PICTURES[name ?? ""];
    if (!drawn) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 16 9">${drawn}</svg>`,
    });
  });
  await page.route(`**/api/v1/activities/${ID}`, (route) => {
    const patch = route.request().postDataJSON() as { version: number; title?: string };
    seen.patches.push(patch);
    if (patch.version !== world.version)
      return route.fulfill({ status: 409, json: { error: { code: "STALE_ACTIVITY_VERSION" } } });
    Object.assign(world, patch, { version: patch.version + 1 });
    return route.fulfill({ json: activity(world) });
  });
  await page.route(`**/api/v1/activities/${ID}/cover`, (route) => {
    const adding = route.request().method() === "POST";
    if (adding) seen.sent.push(fileIn(route.request().postDataBuffer()));
    else seen.removed += 1;
    if (seen.status === 0) return route.abort();
    if (seen.status !== 200)
      return route.fulfill({ status: seen.status, json: { error: { code: "X", message: "x" } } });
    saved(adding ? picture(`sent-${seen.sent.length}`) : null);
    return adding
      ? route.fulfill({ json: { cover_url: world.cover, version: world.version } })
      : route.fulfill({ status: 204 });
  });
  return seen;
}

const PLACE = "3.1390N 101.6869E";

/**
 * A photo as a phone saves it: on its side with a note to turn it (EXIF orientation 6), and with the
 * place where it was taken. Turned, it is 3000×4000: red, green and blue from top to bottom, with a
 * white edge on the left.
 */
async function phonePhoto(page: Page): Promise<Buffer> {
  const drawn = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 4000;
    canvas.height = 3000;
    const pen = canvas.getContext("2d")!;
    for (const [index, colour] of ["red", "lime", "blue"].entries()) {
      pen.fillStyle = colour;
      pen.fillRect(index * 1333, 0, 1400, 3000);
    }
    pen.fillStyle = "white";
    pen.fillRect(0, 2700, 4000, 300);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1]!;
  });
  const jpeg = Buffer.from(drawn, "base64");
  const exif = Buffer.alloc(48 + PLACE.length + 1);
  exif.writeUInt16BE(0xffe1, 0);
  exif.writeUInt16BE(exif.length - 2, 2);
  exif.write("Exif\0\0II*\0", 4, "latin1");
  exif.writeUInt32LE(8, 14);
  exif.writeUInt16LE(2, 18);
  // ImageDescription: a text of its own, after the two entries.
  exif.writeUInt16LE(0x010e, 20);
  exif.writeUInt16LE(2, 22);
  exif.writeUInt32LE(PLACE.length + 1, 24);
  exif.writeUInt32LE(38, 28);
  // Orientation.
  exif.writeUInt16LE(0x0112, 32);
  exif.writeUInt16LE(3, 34);
  exif.writeUInt32LE(1, 36);
  exif.writeUInt16LE(6, 40);
  exif.write(PLACE, 48, "latin1");
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]);
}

async function choose(page: Page, buffer: Buffer, name = "court.jpg", mimeType = "image/jpeg") {
  const chooser = page.waitForEvent("filechooser");
  await part(page)
    .getByRole("button", { name: /^(Add a|Replace) photo$/ })
    .click();
  await (await chooser).setFiles({ name, mimeType, buffer });
}

/** The size of a picture, and its colour at the top, the middle, the bottom and the left edge. */
const look = (page: Page, file: Buffer) =>
  page.evaluate(
    async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      const [width, height] = [image.naturalWidth, image.naturalHeight];
      Object.assign(canvas, { width, height });
      const pen = canvas.getContext("2d")!;
      pen.drawImage(image, 0, 0);
      const colours = [
        [0.5, 0.03],
        [0.5, 0.5],
        [0.5, 0.97],
        [0.03, 0.5],
      ].map(([x, y]) => {
        const [red, green, blue] = pen.getImageData(x! * width, y! * height, 1, 1).data;
        return [red! > 128 && "red", green! > 128 && "green", blue! > 128 && "blue"]
          .filter(Boolean)
          .join("+");
      });
      return { width, height, colours };
    },
    `data:image/jpeg;base64,${file.toString("base64")}`,
  );
const WHITE = "red+green+blue";

test(
  "a phone's photo is turned, cut, made smaller and sent without where it was taken",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const seen = await serve(page, { ...HOST });
    await page.goto(MANAGE);
    await expect(drawing(part(page))).toBeVisible();
    const original = await phonePhoto(page);
    expect(original.includes(PLACE)).toBe(true);
    await choose(page, original);
    await save(page).click();
    await expect(page.getByText("Photo saved.", { exact: true })).toBeVisible();
    await expect(crop(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Replace photo" })).toBeFocused();
    await expect(photos(part(page))).toHaveAttribute("src", picture("sent-1"));

    expect(seen.sent).toHaveLength(1);
    const sent = seen.sent[0]!;
    // A whole JPEG, from its first mark to its last.
    expect([sent.readUInt16BE(0), sent.readUInt16BE(sent.length - 2)]).toEqual([0xffd8, 0xffd9]);
    expect(sent.includes("Exif")).toBe(false);
    expect(sent.includes(PLACE)).toBe(false);
    expect(await look(page, sent)).toEqual({
      width: 1600,
      height: 900,
      colours: ["red", "green", "blue", WHITE],
    });
  },
);

test("the arrow keys, dragging and the slider choose the part that is sent", async ({ page }) => {
  const seen = await serve(page, { ...HOST });
  await page.goto(MANAGE);
  const original = await phonePhoto(page);
  const large = { width: 1600, height: 900 };
  for (const { move, expected } of [
    {
      // Down moves the photo down, so its top shows.
      move: async () => {
        await area(page).focus();
        for (let press = 0; press < 25; press += 1) await page.keyboard.press("ArrowDown");
      },
      expected: { ...large, colours: ["red", "red", "green", WHITE] },
    },
    {
      move: async () => {
        const box = (await area(page).boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2, box.y - 300, { steps: 4 });
        await page.mouse.up();
      },
      expected: { ...large, colours: ["green", "blue", "blue", WHITE] },
    },
    {
      // A third of the photo is less than 1600 pixels wide, and is not made larger.
      move: () => crop(page).getByRole("slider", { name: "Zoom" }).press("End"),
      expected: { width: 1000, height: 563, colours: ["green", "green", "green", "green"] },
    },
  ]) {
    await choose(page, original);
    await expect(crop(page).locator("img")).toBeVisible();
    await waitForFiniteAnimations(page);
    // The frame fills its place, so the part that is seen is the part that is sent.
    const [frame, place] = [
      (await area(page).boundingBox())!,
      (await area(page).locator("..").boundingBox())!,
    ];
    expect(frame.width).toBeCloseTo(place.width, 0);
    expect(frame.height).toBeCloseTo(place.height, 0);
    await move();
    await save(page).click();
    await expect(crop(page)).toHaveCount(0);
    expect(await look(page, seen.sent.at(-1)!)).toEqual(expected);
  }
});

for (const [status, name, viewport] of [
  [503, "the server answers 503", PHONE],
  [0, "the connection breaks", DESKTOP],
] as const)
  test(`${name}: the photo and the unsaved text stay, and both can be saved`, async ({ page }) => {
    const seen = await serve(page, { ...HOST });
    await page.setViewportSize(viewport);
    await page.goto(MANAGE);
    const title = page.getByLabel("Activity name");
    await title.fill("Doubles at eight");
    seen.status = status;
    await choose(page, await phonePhoto(page));
    await area(page).press("ArrowUp");
    const image = crop(page).locator("img");
    const place = () => image.evaluate((element: HTMLElement) => element.style.transform);
    const chosen = await place();
    await save(page).click();
    await expect(crop(page).getByRole("alert")).toHaveText(FAILED);
    await expect(save(page)).toBeFocused();
    expect(await place()).toBe(chosen);

    seen.status = 200;
    await save(page).click();
    await expect(page.getByText("Photo saved.", { exact: true })).toBeVisible();
    await expect(crop(page)).toHaveCount(0);
    expect(seen.sent).toHaveLength(2);
    expect(seen.sent[1]!.equals(seen.sent[0]!)).toBe(true);

    await expect(title).toHaveValue("Doubles at eight");
    await expect(page.getByText(/The activity changed/)).toHaveCount(0);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Activity updated.", { exact: true })).toBeVisible();
    // Version 3 before the photo, 4 with it.
    expect(seen.patches).toEqual([{ version: 4, title: "Doubles at eight" }]);
    await expect(photos(part(page))).toHaveAttribute("src", picture("sent-2"));
  });

test("the details can be saved after each change of the photo while the activity cannot be read", async ({
  page,
}) => {
  const world: World = { ...HOST };
  const seen = await serve(page, world);
  await page.goto(MANAGE);
  const title = page.getByLabel("Activity name");
  const details = page.getByRole("button", { name: "Save changes" });
  const warning = page.getByText(/The activity changed/);
  await title.fill("Doubles at eight");
  await page.route("**/api/v1/activities/Game1abcde", (route) => route.abort());

  await choose(page, await phonePhoto(page));
  await save(page).click();
  await expect(page.getByText("Photo saved.", { exact: true })).toBeVisible();
  await expect(crop(page)).toHaveCount(0);
  await details.click();
  await expect(page.getByText("Activity updated.", { exact: true })).toBeVisible();
  await expect(photos(part(page))).toHaveAttribute("src", picture("sent-1"));

  await title.fill("Doubles at nine");
  await part(page).getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("Photo removed.", { exact: true })).toBeVisible();
  await details.click();
  // Every change of the photo is a version of its own.
  const patches = [
    { version: 4, title: "Doubles at eight" },
    { version: 6, title: "Doubles at nine" },
  ];
  await expect.poll(() => seen.patches).toEqual(patches);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Doubles at nine");
  await expect(warning).toHaveCount(0);

  // On another device: this is still said, and nothing of it is overwritten.
  await title.fill("Doubles at ten");
  Object.assign(world, { title: "Singles", version: world.version! + 1 });
  await details.click();
  await expect(warning).toBeVisible();
  await expect(title).toHaveValue("Doubles at ten");
  expect(world.title).toBe("Singles");
});

test("a HEIC photo and one over 20 MB are refused at once, and nothing is sent", async ({
  page,
}) => {
  const seen = await serve(page, { ...HOST });
  await page.goto(MANAGE);
  const good = await phonePhoto(page);
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic\0\0\0\0mif1heic")]);
  await choose(page, heic, "IMG_0001.HEIC", "image/heic");
  await expect(part(page).getByRole("alert")).toContainText("HEIC photos from an iPhone");
  await choose(page, Buffer.concat([good, Buffer.alloc(20 * 1024 ** 2)]));
  await expect(part(page).getByRole("alert")).toHaveText(
    "This photo is larger than 20 MB. Choose a smaller one.",
  );
  await expect(crop(page)).toHaveCount(0);
  // Named as a photo, but the browser cannot open it.
  await choose(page, Buffer.concat([good.subarray(0, 4), Buffer.from("not a photo")]));
  await expect(part(page).getByRole("alert")).toHaveText(
    "This photo cannot be used. Choose another one.",
  );
  await choose(page, good);
  await expect(crop(page)).toBeVisible();
  await expect(page.getByText("This photo cannot be used.")).toHaveCount(0);
  expect(seen.sent).toHaveLength(0);
});

test("a photo is removed at once before the start, and after a question from then on", async ({
  page,
}) => {
  const world: World = { ...HOST, cover: picture("busy") };
  const seen = await serve(page, world);
  await page.goto(MANAGE);
  await expect(photos(part(page))).toBeVisible();
  await part(page).getByRole("button", { name: "Remove photo" }).press("Enter");
  await expect(page.getByText("Photo removed.", { exact: true })).toBeVisible();
  await expect(photos(page)).toHaveCount(0);
  await expect(drawing(part(page))).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a photo" })).toBeFocused();
  expect(seen.removed).toBe(1);

  Object.assign(world, { cover: picture("busy"), startsAt: "2026-01-01T00:00:00Z" });
  await page.reload();
  const remove = page.getByRole("button", { name: "Remove photo" });
  const cancel = page.getByRole("button", { name: "Cancel activity" });
  await expect(part(page)).toHaveCount(0);
  await remove.click();
  const question = page.getByRole("dialog", { name: "Remove this photo?" });
  await question.getByRole("button", { name: "Keep photo" }).click();
  await expect(question).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(seen.removed).toBe(1);
  // It comes before Cancel activity, which stays the last thing on the page.
  const [first, last] = [(await remove.boundingBox())!, (await cancel.boundingBox())!];
  expect(first.y < last.y || first.x < last.x).toBe(true);
  await remove.click();
  await question.getByRole("button", { name: "Remove photo" }).click();
  await expect(question).toHaveCount(0);
  await expect(remove).toHaveCount(0);
  expect(seen.removed).toBe(2);
});

/**
 * The lowest contrast of a text with what is really drawn behind it: the letters are made invisible,
 * and every pixel where they were is compared with their colour.
 */
async function lowestContrast(text: Locator): Promise<number> {
  const page = text.page();
  const { colour, lines } = await text.evaluate((element: HTMLElement) => {
    const colour = getComputedStyle(element).color;
    const range = document.createRange();
    range.selectNodeContents(element);
    element.style.setProperty("transition", "none", "important");
    element.style.setProperty("color", "transparent", "important");
    return {
      colour,
      lines: [...range.getClientRects()].map(({ x, y, width, height }) => ({
        x,
        y,
        width,
        height,
      })),
    };
  });
  const pictures: string[] = [];
  for (const clip of lines) pictures.push((await page.screenshot({ clip })).toString("base64"));
  await text.evaluate((element: HTMLElement) => element.removeAttribute("style"));
  return page.evaluate(
    async ({ colour, pictures }) => {
      const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const light = (rgb: ArrayLike<number>) =>
        [0.2126, 0.7152, 0.0722].reduce((sum, share, index) => {
          const part = rgb[index]! / 255;
          return sum + share * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
        }, 0.05);
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
      const letters = light(pen.getImageData(0, 0, 1, 1).data);
      let lowest = 21;
      for (const picture of pictures) {
        const image = new Image();
        image.src = `data:image/png;base64,${picture}`;
        await image.decode();
        Object.assign(pen.canvas, { width: image.width, height: image.height });
        pen.drawImage(image, 0, 0);
        const { data } = pen.getImageData(0, 0, image.width, image.height);
        for (let index = 0; index < data.length; index += 4) {
          const behind = light(data.subarray(index, index + 3));
          lowest = Math.min(lowest, Math.max(letters, behind) / Math.min(letters, behind));
        }
      }
      return lowest;
    },
    { colour, pictures },
  );
}

const scan = async (page: Page) => {
  await waitForFiniteAnimations(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join()}`);
};
const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const viewport of [PHONE, { width: 768, height: 1024 }, DESKTOP])
  for (const colorScheme of ["light", "dark"] as const)
    test(`the cover can be read on an all-white photo: ${viewport.width}, ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize(viewport);
      const world: World = { ...VISITOR, cover: picture("white"), confirmed: 8 };
      await serve(page, world);
      await page.addInitScript(() => {
        navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
      });
      for (const title of [
        "Futsal",
        "Beginner friendly badminton doubles with a coach at the community hall, all levels welcome",
      ]) {
        world.title = title;
        await page.goto(PAGE);
        await expect(cover(page).locator("img[data-photo]")).toBeVisible();
        await waitForFiniteAnimations(page);
        const heading = cover(page).getByRole("heading", { name: title });
        const date = cover(page).getByText("Sat, 19 Dec", { exact: true });
        const copy = cover(page).getByRole("button", { name: "Copy link" });
        const box = (await cover(page).boundingBox())!;
        for (const text of [heading, date, copy]) {
          // All of it is on the cover, also when a long title makes the cover taller.
          const { x, width } = (await text.boundingBox())!;
          expect(x).toBeGreaterThanOrEqual(box.x);
          expect(x + width).toBeLessThanOrEqual(box.x + box.width);
          expect(await lowestContrast(text)).toBeGreaterThanOrEqual(4.5);
        }

        // 16:9 up to 400 px, plus the gold line. The photo fills all of it.
        const image = (await photos(cover(page)).boundingBox())!;
        expect(box.height).toBeLessThanOrEqual(Math.max(402, (box.width * 9) / 16 + 2));
        expect(image.width).toBeCloseTo(box.width, 0);
        expect(image.height).toBeCloseTo(box.height - 2, 0);
        // Under it, not on it.
        for (const text of ["Sports", "All levels", "Full"])
          await expect(cover(page).getByText(text, { exact: true })).toHaveCount(0);

        // Where the link cannot be copied, its field has a place of its own on the cover.
        await copy.click();
        const field = cover(page).getByRole("textbox", { name: "Activity link" });
        await expect(field).toBeFocused();
        const [below, under] = [(await field.boundingBox())!, (await date.boundingBox())!];
        expect(below.y + below.height).toBeLessThanOrEqual(under.y);
        expect(await pageWidth(page)).toBeLessThanOrEqual(viewport.width);
      }
      expect(await scan(page)).toEqual([]);
    });

for (const viewport of [PHONE, DESKTOP])
  test(`the card, the panel and the page show the photo, or the drawing without one: ${viewport.width}`, async ({
    page,
  }) => {
    const world: World = { ...VISITOR, cover: picture("white") };
    await serve(page, world);
    await page.setViewportSize(viewport);
    const card = page.getByRole("link", { name: /Doubles night/ }).first();
    const panel = page.getByRole("dialog", { name: "Doubles night, intermediate" });
    // Removed is what a page that was opened a while ago still asks for.
    for (const address of [picture("white"), picture("removed")]) {
      world.cover = address;
      await page.goto("/explore");
      const shows = async (place: Locator) => {
        if (address === picture("white")) {
          await expect(place.locator(`img[data-photo][src="${address}"]`)).toBeVisible();
          await expect(drawing(place)).toHaveCount(0);
        } else {
          await expect(drawing(place)).toBeVisible();
          await expect(photos(place)).toHaveCount(0);
        }
      };
      await shows(card);
      await card.click();
      await shows(panel);
      await waitForFiniteAnimations(page);
      expect(
        await lowestContrast(panel.getByRole("button", { name: "Close" })),
      ).toBeGreaterThanOrEqual(3);
      await panel.getByRole("link", { name: "View details" }).click();
      await expect(panel).toHaveCount(0);
      await shows(cover(page));
    }
  });

test("someone who left an invite-only activity sees the drawing, and no broken picture", async ({
  page,
}) => {
  // As the server does (ADR 0031): the page and the photo are for those with a place, but the
  // answer to an invitation has the photo's address all the same.
  const world: World = { ...MEMBER, visibility: "invite_only", cover: picture("white") };
  await serve(page, world);
  for (const address of [`**${picture("white")}`, "**/api/v1/activities/Game1abcde"])
    await page.route(address, (route) =>
      world.role === "visitor"
        ? route.fulfill({ status: 404, json: { error: { code: "ACTIVITY_NOT_FOUND" } } })
        : route.fallback(),
    );
  await page.route("**/invites/redeem", (route) => route.fulfill({ json: activity(world) }));
  const photo = cover(page).locator("img[data-photo]");
  const preview = page.getByText("Invitation preview");
  const join = page.getByRole("button", { name: "Join activity" });
  const leave = async () => {
    world.after = { role: "visitor", actions: ["join"], rsvpStatus: null };
    await page.getByRole("button", { name: "Leave activity" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Leave activity" }).click();
  };
  const noPhoto = async () => {
    await expect(photos(page)).toHaveCount(0);
    const broken = () => [...document.images].filter((image) => !image.naturalWidth).length;
    expect(await page.evaluate(broken)).toBe(0);
  };

  await page.goto(PAGE);
  await expect(photo).toBeVisible();
  await leave();
  await expect(page.getByRole("heading", { name: "This activity is not available" })).toBeVisible();
  await noPhoto();

  await page.goto(`${PAGE}#invite=example-invite`);
  await expect(preview).toBeVisible();
  await expect(drawing(cover(page))).toBeVisible();
  await noPhoto();
  world.after = MEMBER;
  await join.click();
  await expect(preview).toHaveCount(0);
  await expect(photo).toBeVisible();

  // Leaving with the invitation open: the page stays, and the browser already has the photo.
  await page.goto(`${PAGE}#invite=example-invite`);
  await expect(preview).toBeVisible();
  await expect(photo).toBeVisible();
  await leave();
  await expect(join).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(drawing(cover(page))).toBeVisible();
  await noPhoto();
});

for (const colorScheme of ["light", "dark"] as const)
  for (const viewport of [PHONE, DESKTOP])
    test(`axe is clean on the photo's part, the crop and the question: ${viewport.width}, ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize(viewport);
      const world: World = { ...HOST, cover: picture("busy") };
      const seen = await serve(page, world);
      await page.goto(MANAGE);
      await expect(photos(part(page))).toBeVisible();
      const preview = async () =>
        (await photos(part(page)).boundingBox())!.y - (await part(page).boundingBox())!.y;
      const before = await preview();
      await choose(page, Buffer.from("nothing"));
      const message = part(page).getByRole("alert");
      await expect(message).toBeVisible();
      // It can be seen at once, also on a phone with the bar at the bottom, and moves nothing.
      await expect
        .poll(() =>
          message.evaluate((element) => {
            const { left, bottom } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(left + 4, bottom - 4));
          }),
        )
        .toBe(true);
      expect(await preview()).toBe(before);
      expect(await scan(page)).toEqual([]);
      expect(await pageWidth(page)).toBeLessThanOrEqual(viewport.width);

      seen.status = 503;
      await choose(page, await phonePhoto(page));
      await save(page).click();
      await expect(crop(page).getByRole("alert")).toHaveText(FAILED);
      expect(await scan(page)).toEqual([]);
      // Nothing of it is outside the screen, and what does not fit can be scrolled to.
      const dialog = (await crop(page).boundingBox())!;
      expect(dialog.y).toBeGreaterThanOrEqual(0);
      expect(dialog.y + dialog.height).toBeLessThanOrEqual(viewport.height);
      await crop(page).getByRole("button", { name: "Cancel" }).click();
      await expect(crop(page)).toHaveCount(0);

      world.startsAt = "2026-01-01T00:00:00Z";
      await page.reload();
      await page.getByRole("button", { name: "Remove photo" }).click();
      await expect(page.getByRole("dialog", { name: "Remove this photo?" })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

for (const [locale, add, title] of [
  ["zh-CN", "添加照片", "选择要显示的部分"],
  ["ms", "Tambah foto", "Pilih bahagian yang dipaparkan"],
] as const)
  test(`nothing of the photo's texts is cut on a small phone in ${locale}`, async ({ page }) => {
    const seen = await serve(page, { ...HOST });
    await page.route("**/api/v1/users/me/settings", (route) =>
      route.fulfill({ json: { locale, theme: "light" } }),
    );
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(MANAGE);
    const button = page.getByRole("button", { name: add, exact: true });
    const cut = (place: Locator) =>
      place.evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>("button, h2, p, label")]
          .filter((element) => {
            const text = document.createRange();
            text.selectNodeContents(element);
            const [inner, outer] = [text.getBoundingClientRect(), element.getBoundingClientRect()];
            return inner.right > outer.right + 1 || inner.left < outer.left - 1;
          })
          .map((element) => element.textContent),
      );
    await expect(button).toBeVisible();
    expect(await cut(page.locator("section").filter({ has: button }))).toEqual([]);
    expect(await pageWidth(page)).toBeLessThanOrEqual(320);

    const chooser = page.waitForEvent("filechooser");
    await button.click();
    await (
      await chooser
    ).setFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await phonePhoto(page) });
    const dialog = page.getByRole("dialog", { name: title });
    seen.status = 429;
    await dialog.getByRole("button").nth(1).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(await cut(dialog)).toEqual([]);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  });

test("the built app keeps to its CSP, and says when the crop dialog cannot be downloaded", async ({
  page,
}) => {
  await useProductionCsp(page);
  await page.routeWebSocket("**/ws/me*", () => {});
  const seen = await serve(page, { ...HOST });
  await page.goto(MANAGE);
  const title = page.getByLabel("Activity name");
  await title.fill("Doubles at eight");
  const photo = await phonePhoto(page);
  const code = /\/assets\/CropDialog-[\w-]+\.js$/;
  await page.route(code, (route) => route.abort());
  await choose(page, photo);
  await expect(part(page).getByRole("alert")).toContainText("The photo could not be opened.");
  await expect(title).toHaveValue("Doubles at eight");

  await page.unroute(code);
  await choose(page, photo);
  await save(page).click();
  await expect(photos(part(page))).toBeVisible();
  await expect(title).toHaveValue("Doubles at eight");
  expect(await look(page, seen.sent[0]!)).toMatchObject({ width: 1600, height: 900 });
  await expectNoCspViolations(page);
});

test("Back closes the crop window, and the photo that was not sent is gone after a reload", async ({
  page,
}) => {
  const seen = await serve(page, { ...HOST });
  await gotoFromOutside(page, MANAGE);
  const photo = await phonePhoto(page);
  await expectBackCloses(page, { dialog: crop(page), open: () => choose(page, photo) });
  expect(seen.sent).toEqual([]);
});

test("Back closes the question about removing a photo", async ({ page }) => {
  const world: World = { ...HOST, cover: picture("busy"), startsAt: "2026-01-01T00:00:00Z" };
  const seen = await serve(page, world);
  await gotoFromOutside(page, MANAGE);
  await expectBackCloses(page, {
    dialog: page.getByRole("dialog", { name: "Remove this photo?" }),
    open: () => page.getByRole("button", { name: "Remove photo" }).click(),
  });
  expect(seen.removed).toBe(0);
});
