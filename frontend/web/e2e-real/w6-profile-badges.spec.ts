import {
  expect,
  test as base,
  type APIResponse,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { Schemas } from "../src/lib/api";
import {
  finish,
  fixture,
  fixtureData,
  join,
  makeVenue,
  publish,
  read,
  signIn,
  state,
  watchInbox,
  type Seed,
  type Venue,
} from "./w6-fixtures";

type Role = "host" | "a" | "b";
type Cast = {
  open: (role: Role | "guest") => Promise<Page>;
  email: (role: Role) => string;
  profile: (role: Role) => string;
  seed: Seed;
};
const api = "/api/v1";
const firstBadge = "First verified attendance";
const hiddenHost = "Host (name kept private)";

const test = base.extend<{ cast: Cast }>({
  cast: async ({ browser, baseURL }, use) => {
    const run = randomBytes(4).toString("hex");
    const email = (role: Role) => `w3-${run}-${role}@example.com`;
    const profile = (role: Role) => `w3_${run}_${role}`;
    const password = "W6! " + randomBytes(15).toString("hex");
    const seed = JSON.parse(
      await fixture(["seed", run], {
        ...process.env,
        GATHERX_W3_TEST_PASSWORD: password,
      }),
    ) as Seed;
    const contexts: BrowserContext[] = [];
    const open = async (role: Role | "guest") => {
      const context = await browser.newContext({
        baseURL,
        locale: "en-GB",
        viewport: { width: 1440, height: 900 },
      });
      contexts.push(context);
      const page = await context.newPage();
      if (role !== "guest") await signIn(page, email(role), password);
      return page;
    };
    try {
      await use({ open, email, profile, seed });
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  },
});

const badgeRows = (page: Page, username: string) =>
  read<Schemas["ProfileBadges"]>(page, `/users/${username}/badges`);
const inbox = (page: Page) => read<Schemas["NotificationPage"]>(page, "/notifications");
const badgeMail = (email: string) =>
  fixtureData<{ subject: string; id: string }[]>(["mail", email]);
const drain = () => fixture(["drain-outbox"]);

test("verified attendance awards once, updates the inbox live and survives correction", async ({
  cast,
  request,
}) => {
  const smtp = new URL(process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025");
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(smtp.hostname);
  const settings = await request.get(new URL("/api/v1/webui", smtp).href);
  await expect(settings).toBeOK();
  expect((await settings.json()).MessageRelay.Enabled).toBe(false);

  const host = await cast.open("host");
  const member = await cast.open("a");
  const participant = await read<Schemas["Profile"]>(member, "/users/me");
  const venue = await makeVenue(host, cast.seed.areaId, "W6 Live Court");
  const activity = await publish(host, cast.seed, "W6 Live award", venue, 2);
  expect(activity.confirmed_count).toBe(1);
  await join(member, activity);
  await drain();
  await fixture(["drain-notifications"]);
  const mailBefore = await badgeMail(cast.email("a"));
  expect(mailBefore.length).toBeGreaterThan(0);
  await finish(activity);

  const before = await inbox(member);
  await watchInbox(member);
  const bell = member.locator('a[href="/notifications"]:visible');
  await expect(bell).toContainText(`${before.unread_count} unread`);
  const notice = member.getByText(`Badge earned: ${firstBadge}.`, { exact: false });
  await expect(notice).toHaveCount(0);
  await host.goto(`/a/${activity.public_slug}/manage`);
  await host.getByRole("tab", { name: "Attendance", exact: true }).click();
  const row = host.getByRole("tabpanel", { name: "Attendance" });
  await expect(row.getByText("W3 Host", { exact: true })).toHaveCount(0);
  const attendanceSaved = () =>
    host.waitForResponse(
      (response) =>
        response.url().endsWith(`/activities/${activity.id}/attendance`) &&
        response.request().method() === "PUT",
    );
  const verified = attendanceSaved();
  await row.getByRole("button", { name: "Present: W3 Player A" }).click();
  expect((await verified).ok()).toBe(true);
  await expect(row.getByRole("button", { name: "Present: W3 Player A" })).toBeDisabled();
  expect(await state(activity)).toEqual({
    events: [{ event_type: "attendance.verified", delivered: false, revision: "1" }],
    awards: [],
    ledger: [],
    notices: [],
  });
  expect(await fixtureData(["drain-badges"])).toEqual({ verified: 1, awarded: 1 });
  await drain();
  await expect(notice).toHaveCount(1, { timeout: 1_000 });
  await expect(bell).toContainText(`${before.unread_count + 1} unread`, { timeout: 1_000 });
  const awarded = await state(activity);
  expect(awarded.ledger).toMatchObject([{ user: participant.id, revision: 1 }]);
  expect(awarded.events).toEqual([
    { event_type: "attendance.verified", delivered: true, revision: "1" },
    { event_type: "badge.awarded", delivered: true, revision: null },
  ]);
  expect(awarded.awards).toEqual([
    { id: expect.any(String), at: expect.any(String), user: participant.id, code: "attended_1" },
  ]);
  expect(awarded.notices).toEqual([
    { user: participant.id, channel: "in_app", badge: awarded.awards[0].id },
  ]);
  expect((await badgeRows(host, cast.profile("host"))).items).toEqual([]);
  expect((await inbox(host)).items.filter(({ kind }) => kind === "badge_awarded")).toEqual([]);
  await member.goto(`/u/${cast.profile("a")}`);
  await expect(
    member.getByRole("region", { name: "Attendance badges" }).getByText(firstBadge),
  ).toBeVisible();

  const absent = row.getByRole("button", { name: "Absent: W3 Player A" });
  await absent.click();
  const correction = host.getByRole("dialog", { name: "Correct attendance for W3 Player A" });
  await correction.getByLabel("Reason").fill("Verified against the fixture sign-in sheet.");
  const correctedResponse = attendanceSaved();
  await correction.getByRole("button", { name: "Save changes" }).click();
  expect((await correctedResponse).ok()).toBe(true);
  await expect(absent).toBeDisabled();
  expect(await fixtureData(["drain-badges"])).toEqual({ verified: 1, awarded: 0 });
  await drain();
  expect(await fixtureData(["drain-badges"])).toEqual({ verified: 0, awarded: 0 });
  const corrected = await state(activity);
  expect(corrected).toMatchObject({ ledger: [], awards: awarded.awards, notices: awarded.notices });
  expect(corrected.events).toContainEqual({
    event_type: "attendance.verified",
    delivered: true,
    revision: "2",
  });
  await member.reload();
  await expect(
    member.getByRole("region", { name: "Attendance badges" }).getByText(firstBadge),
  ).toBeVisible();
  await fixture(["drain-notifications"]);
  expect(await badgeMail(cast.email("a"))).toEqual(mailBefore);
  console.log("W6-RECORD live badge=1 inbox=1 host=0 corrected-ledger=0 revoked=0 badge-mail=0");
});

test("backfill is silent, repeatable and uses the original verification time", async ({ cast }) => {
  const host = await cast.open("host");
  const member = await cast.open("a");
  const venue = await makeVenue(host, cast.seed.areaId, "W6 Historical Court");
  const activity = await publish(host, cast.seed, "W6 Historical verification", venue, 2);
  await join(member, activity);
  await drain();
  await fixture(["drain-notifications"]);
  const mailBefore = await badgeMail(cast.email("a"));
  const before = await inbox(member);
  // Seed the historical label through the guarded fixture, before the badge machinery existed.
  const historical = await finish(activity, "--days", "3", "--label", "attended");
  expect((await state(activity)).awards).toEqual([]);
  expect(await fixture(["w6-backfill"])).toMatch(/awarded 1 new badges/);
  const awarded = await state(activity);
  expect(awarded.awards).toEqual([
    {
      id: expect.any(String),
      user: expect.any(String),
      code: "attended_1",
      at: historical.verifiedAt,
    },
  ]);
  expect(awarded.ledger).toMatchObject([
    { user: awarded.awards[0].user, revision: 1, at: historical.verifiedAt },
  ]);
  expect(awarded.events).toEqual([]);
  expect(awarded.notices).toEqual([]);
  expect(await fixture(["w6-backfill"])).toMatch(/awarded 0 new badges/);
  expect(await state(activity)).toEqual(awarded);
  await drain();
  await fixture(["drain-notifications"]);
  expect((await inbox(member)).items.map(({ id }) => id)).toEqual(before.items.map(({ id }) => id));
  expect(await badgeMail(cast.email("a"))).toEqual(mailBefore);
  console.log("W6-RECORD backfill=1,0 original-time=verified notices=0 mail=0");
});

async function visibility(page: Page, label: string) {
  await page.goto("/settings/privacy");
  const choice = page.getByRole("radio", { name: label, exact: true });
  await choice.click();
  await expect(page.getByRole("status")).toHaveText("Profile visibility saved.");
  await expect(choice).toBeChecked();
}

async function uploadAvatar(page: Page, username: string) {
  await page.goto(`/u/${username}`);
  await page.getByRole("button", { name: "Edit profile" }).click();
  const editor = page.getByRole("dialog", { name: "Edit profile" });
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 180;
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = "#202020";
    paint.fillRect(0, 0, 90, 180);
    return canvas.toDataURL().split(",")[1];
  });
  const chooser = page.waitForEvent("filechooser");
  await editor.getByRole("button", { name: "Choose avatar" }).click();
  await (
    await chooser
  ).setFiles({ name: "fixture.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") });
  const crop = editor.getByRole("group", { name: "Crop avatar with the arrow keys" });
  await crop.press("ArrowRight");
  const uploaded = page.waitForResponse(
    (response) =>
      response.url().endsWith("/users/me/avatar") && response.request().method() === "POST",
  );
  await editor.getByRole("button", { name: "Upload avatar" }).click();
  expect((await uploaded).ok()).toBe(true);
  const profile = await read<Schemas["ProfileView"]>(page, `/users/${username}`);
  expect(profile.avatar_url).toMatch(/^\/media\/avatar\/.+\.webp$/);
  return profile.avatar_url!;
}

async function equalMissing(denied: APIResponse, absent: APIResponse) {
  expect(denied.status()).toBe(404);
  expect(absent.status()).toBe(404);
  const signature = async (reply: APIResponse) => {
    const { code, message, details } = (await reply.json()).error;
    return { code, message, details };
  };
  expect(await signature(denied)).toEqual(await signature(absent));
}

test("profile, charts, history, badges and avatar follow all twelve visibility cases", async ({
  cast,
}) => {
  const [owner, member, stranger, guest] = await Promise.all(
    (["a", "host", "b", "guest"] as const).map(cast.open),
  );
  const username = cast.profile("a");
  const ownerVenue = await makeVenue(owner, cast.seed.areaId, "W6 Own Profile Court");
  const venue = await makeVenue(member, cast.seed.areaId, "W6 Shared Profile Court");
  const hosted = await publish(owner, cast.seed, "W6 Public hosted", ownerVenue, 2);
  await finish(hosted, "--days", "2");
  const records = [
    ["W6 Public attended", "attended", "public"],
    ["W6 Unlisted attended", "attended", "unlisted"],
    ["W6 Invite attended", "attended", "invite_only"],
    ["W6 Public no-show", "no_show", "public"],
    ["W6 Public unknown", "unknown", "public"],
  ] as const;
  const days: string[] = [];
  for (const [index, [title, label, scope]] of records.entries()) {
    const item = await publish(member, cast.seed, title, venue, 2);
    await join(owner, item);
    days.push(
      (await finish(item, "--days", String(index + 3), "--label", label, "--visibility", scope))
        .day,
    );
  }
  expect(await fixture(["w6-backfill"])).toMatch(/awarded 1 new badges/);
  const avatar = await uploadAvatar(owner, username);
  const missingAvatar = "/media/avatar/00000000-0000-4000-8000-000000000000.webp";
  const first = await stranger.request.get(avatar);
  await expect(first).toBeOK();
  const etag = first.headers().etag;
  expect(etag).toBeTruthy();
  const conditional = { headers: { "If-None-Match": etag } };
  const cached = await stranger.request.get(avatar, conditional);
  expect(cached.status()).toBe(304);
  expect(cached.headers()["cache-control"]).toBe("private, no-cache");
  const levels = [
    ["Everyone", 4],
    ["Shared activity members", 2],
    ["Only you", 1],
  ] as const;
  for (const [choice, allowedCount] of levels) {
    if (choice !== "Everyone") await visibility(owner, choice);
    for (const [index, viewer] of [owner, member, stranger, guest].entries()) {
      const own = index === 0;
      await viewer.goto(`/u/${username}`);
      if (index >= allowedCount) {
        await expect(viewer.getByRole("heading", { name: "User not found" })).toBeVisible();
        for (const suffix of ["", "/stats", "/history", "/badges"]) {
          await equalMissing(
            await viewer.request.get(`${api}/users/${username}${suffix}`),
            await viewer.request.get(`${api}/users/w6_nonexistent${suffix}`),
          );
        }
        await equalMissing(
          await viewer.request.get(avatar),
          await viewer.request.get(missingAvatar),
        );
        await viewer.goto("/u/w6_nonexistent");
        await expect(viewer.getByRole("heading", { name: "User not found" })).toBeVisible();
        continue;
      }

      await expect(viewer.getByRole("heading", { name: "W3 Player A", exact: true })).toBeVisible();
      await expect(viewer.locator(`img[src="${avatar}"]`)).toBeVisible();
      await expect(viewer.getByRole("tab", { name: "Groups" })).toHaveCount(own ? 1 : 0);
      await expect(
        viewer.getByRole("region", { name: "Attendance badges" }).getByText(firstBadge),
      ).toBeVisible();
      const photo = await viewer.request.get(avatar);
      await expect(photo).toBeOK();
      expect(photo.headers()).toMatchObject({
        "cache-control": "private, no-cache",
        "content-type": "image/webp",
        "x-content-type-options": "nosniff",
      });
      const profile = await read<Schemas["ProfileView"]>(viewer, `/users/${username}`);
      expect(profile.avatar_url).toBe(avatar);
      expect((await badgeRows(viewer, username)).items).toMatchObject([
        { badge_code: "attended_1" },
      ]);
      const history = await read<Schemas["HistoryPage"]>(viewer, `/users/${username}/history`);
      const titles = own
        ? [hosted.title, ...records.map(([title]) => title)]
        : [hosted.title, records[0][0]];
      expect(history.items.map(({ title }) => title)).toEqual(titles);
      expect(history.items.map(({ outcome }) => outcome)).toEqual(
        own ? ["hosted", ...records.map(([, label]) => label)] : [null, null],
      );
      const historyTab = viewer.getByRole("tab", { name: "History" });
      if (own) await historyTab.click();
      await expect(historyTab).toHaveAttribute("aria-selected", "true");
      const historyPanel = viewer.getByRole("tabpanel", { name: "History" });
      for (const title of titles)
        await expect(historyPanel.getByText(title, { exact: true })).toBeVisible();
      const stats = await read<Schemas["ProfileStats"]>(viewer, `/users/${username}/stats`);
      const count = own ? 3 : 1;
      expect(stats.heatmap).toEqual(
        days
          .slice(0, count)
          .sort()
          .map((date) => ({ date, count: 1 })),
      );
      expect(stats.categories).toEqual([{ category_id: cast.seed.categoryId, count }]);
      expect(stats.show_up_rate).toEqual(own ? { rate: 0.75, attended: 3, no_show: 1 } : null);
      await viewer.getByRole("tab", { name: "Stats" }).click();
      await expect(viewer.getByText(`Last 20 weeks in Malaysia · ${count} attended`)).toBeVisible();
      const rate = viewer.getByRole("region", { name: "Attendance rate" });
      if (own) {
        await expect(rate.getByText("75%", { exact: true })).toBeVisible();
      } else {
        await expect(rate).toHaveCount(0);
      }
    }
  }
  await equalMissing(
    await stranger.request.get(avatar, conditional),
    await stranger.request.get(missingAvatar),
  );
  expect((await owner.request.get(avatar, conditional)).status()).toBe(304);
  console.log("W6-RECORD visibility=4,2,1 profile-roles=12 stats=3,1 ETag=304,404,304");
});

test("Explore omits host identity while a private host has separate detail and chat names", async ({
  cast,
}) => {
  const [host, member, stranger] = await Promise.all((["host", "a", "b"] as const).map(cast.open));
  const venue = await makeVenue(host, cast.seed.areaId, "W6 Host Privacy Court");
  const item = await publish(host, cast.seed, "W6 Host privacy", venue, 2);
  await join(member, item);
  const explore = async () => {
    await stranger.goto(`/explore?cat=futsal&area=${cast.seed.areaId}`);
    const card = stranger.getByRole("link", { name: new RegExp(item.title) });
    await expect(card).toBeVisible();
    await expect(card).not.toContainText(/W3 Host|\bHost\b \(name kept private\)|Hosted by/);
    await expect(card.getByText("Host", { exact: true })).toHaveCount(0);
    return card;
  };
  await explore();
  await visibility(host, "Only you");
  const cards = await read<Schemas["ActivityPage"]>(
    stranger,
    `/activities?area_id=${cast.seed.areaId}`,
  );
  expect(cards.items.find(({ id }) => id === item.id)).toMatchObject({
    organiser_hidden: true,
    organiser_name: "Host",
  });
  const card = await explore();
  await card.click();
  await expect(stranger.getByText(hiddenHost, { exact: true })).toBeVisible();
  await expect(stranger.getByText("W3 Host", { exact: true })).toHaveCount(0);

  const chat = `/chat/${item.public_slug}`;
  await host.goto(chat);
  const message = "W6 host privacy chat fixture";
  const field = host.getByRole("textbox", { name: "Message" });
  await field.fill(message);
  const sent = host.waitForResponse(
    (response) => response.url().endsWith("/messages") && response.request().method() === "POST",
  );
  await field.press("Enter");
  expect((await sent).ok()).toBe(true);
  await drain();
  await member.goto(chat);
  const conversation = member.getByRole("log");
  await expect(conversation.getByText(message, { exact: true })).toBeVisible();
  await expect(conversation.getByText("W3 Host", { exact: true })).toBeVisible();
  await expect(conversation).not.toContainText(hiddenHost);
  const messages = await read<Schemas["MessagePage"]>(member, `/activities/${item.id}/messages`);
  expect(messages.items.find(({ body }) => body === message)).toMatchObject({
    sender_name: "W3 Host",
    sender_is_organiser: true,
  });
  await member.goto(`/u/${cast.profile("host")}`);
  await expect(member.getByRole("heading", { name: "User not found" })).toBeVisible();
  console.log("W6-RECORD organiser card=omitted detail=placeholder chat=real-name");
});

test("hosting order and repeat actions use the source category, area and owned venue", async ({
  cast,
}) => {
  const [host, other] = await Promise.all([cast.open("host"), cast.open("a")]);
  const owned = await makeVenue(host, cast.seed.areaId, "W6 Owned Court");
  const replacement = await makeVenue(host, cast.seed.areaId, "W6 Replacement Court");
  const foreign = await makeVenue(other, cast.seed.areaId, "W6 Foreign Court");
  const attended = await publish(other, cast.seed, "W6 Previous participation", foreign, 2);
  await join(host, attended);
  await finish(attended, "--days", "5", "--label", "attended");
  const previous = await publish(host, cast.seed, "W6 Earlier owned venue", owned, 3, true);
  await finish(previous, "--days", "4");
  const previousForeign = await publish(
    host,
    cast.seed,
    "W6 Earlier foreign venue",
    foreign,
    3,
    true,
  );
  await finish(previousForeign, "--days", "3");
  const upcoming = await publish(host, cast.seed, "W6 Upcoming activity", owned, 3);
  const venues = `/venues?area_id=${cast.seed.areaId}`;
  expect((await read<Venue[]>(host, venues)).map(({ id }) => id)).toContain(foreign.id);
  expect(
    (await read<Venue[]>(host, venues + "&owned_only=true")).map(({ id }) => id).sort(),
  ).toEqual([owned.id, replacement.id].sort());

  await host.goto("/history");
  const participation = host.getByRole("listitem").filter({ hasText: attended.title });
  const filtered = host.waitForResponse((response) => {
    const { pathname, searchParams } = new URL(response.url());
    return (
      pathname === `${api}/activities` &&
      searchParams.get("area_id") === cast.seed.areaId &&
      searchParams.get("category_id") === cast.seed.categoryId
    );
  });
  await participation.getByRole("button", { name: "Join again" }).click();
  await expect(host).toHaveURL(`/explore?cat=futsal&area=${cast.seed.areaId}`);
  expect((await filtered).ok()).toBe(true);
  await host.goto("/hosted");
  await expect(host).toHaveURL("/history?filter=hosting");
  await expect(host.getByRole("tab", { name: "Hosting" })).toHaveAttribute("aria-selected", "true");
  const hosting = host.getByRole("tabpanel", { name: "Hosting" });
  const hosted = hosting.getByRole("link", { name: /W6 (Upcoming|Earlier)/ });
  await expect(hosted).toHaveCount(3);
  await expect(hosted.first()).toContainText(upcoming.title);

  const user = await read<Schemas["Profile"]>(host, "/users/me");
  const draftKey = `gatherx.create.${user.id}`;
  const values = () =>
    host.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").values, draftKey);
  for (const [source, expected] of [
    [previous, owned],
    [previousForeign, null],
  ] as const) {
    const row = hosting.getByRole("listitem").filter({ hasText: source.title });
    await row.getByRole("link", { name: "Host again" }).click();
    await expect(host).toHaveURL("/create");
    const name = host.getByLabel("Venue name", { exact: true });
    const address = host.getByLabel("Address", { exact: true });
    await expect(name).toHaveValue(expected?.name ?? "");
    await expect(address).toHaveValue(expected?.address ?? "");
    expect(await values()).toMatchObject({
      area_id: expected?.area_id ?? "",
      venue_id: expected?.id ?? "",
      date: "",
      start: "",
      end: "",
      paid: false,
      fee: "",
      payment_note: "",
    });
    if (expected) {
      await expect(
        host.locator(`#create-venues option[value="${replacement.name}"]`),
      ).toBeAttached();
      await name.fill(replacement.name);
      await expect(address).toHaveValue(replacement.address);
      await expect.poll(values).toMatchObject({ venue_id: replacement.id });
      await host.evaluate((key) => localStorage.removeItem(key), draftKey);
      await host.goto("/history?filter=hosting");
    }
  }
  console.log(
    "W6-RECORD hosting=upcoming-first repeat=category-and-area venue=owned-only payment=blank",
  );
});
