import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";

/** The Sports category asks a level (PR 6): choose one in the dialog and confirm. */
async function chooseLevel(page: Page, confirm: string, level = "Beginner") {
  const dialog = page.getByRole("dialog", { name: "Your level" });
  await dialog.getByRole("radio", { name: level }).check();
  await dialog.getByRole("button", { name: confirm }).click();
}

// The W5 browser checks, on the real API, PostgreSQL, Redis and Mailpit. No worker runs, so what
// goes through the outbox (the RSVP consumer that writes a notification, then
// `notification.created`) is followed by the `drain-outbox` fixture, and the 1 second is counted
// from the end of the drain, as in W4. The exit tests below the first one add the other halves of
// the worker: `drain-scheduled` (reminder tasks) and `drain-notifications` (email, through the
// real SMTP adapter to Mailpit). Both take `--at`: this run cannot wait a day for a real T-24h, so
// the fixture process acts as if it were that time. Persisted due dates are never changed.
const root = resolve(import.meta.dirname, "../../..");
const runCommand = promisify(execFile);
const LIVE = { timeout: 1_000 };

async function fixture(args: string[], env = process.env) {
  const { stdout } = await runCommand(
    "uv",
    [
      "run",
      "--project",
      "backend",
      "--locked",
      "--offline",
      "python",
      "tests/e2e/w3_fixtures.py",
      ...args,
    ],
    { cwd: root, env, timeout: 60_000 },
  );
  return stdout.trim();
}

/** Runs everything in the outbox, including the events a handled event queues. */
async function drain(expected = 1) {
  const handled = Number(await fixture(["drain-outbox"]));
  expect(handled).toBeGreaterThanOrEqual(expected);
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email or username").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

function place(page: Page) {
  return page.getByRole("region", { name: "Your place" });
}

// By address, not by role: while the pop-up is open the page behind it is aria-hidden, and the
// bell is read at that moment too. `:visible` leaves out the phone bar, which is not shown at 1440.
const bell = (page: Page) => page.locator('a[href="/notifications"]:visible');

type Tracked = { __sockets?: WebSocket[] };

/** Keeps every WebSocket a page opens, so a test can wait until `/ws/me` is open (see W4). */
async function trackSockets(context: BrowserContext) {
  await context.addInitScript(() => {
    const Native = window.WebSocket;
    const opened: WebSocket[] = [];
    (window as unknown as Tracked).__sockets = opened;
    window.WebSocket = class extends Native {
      constructor(...args: ConstructorParameters<typeof WebSocket>) {
        super(...args);
        opened.push(this);
      }
    };
  });
}

async function socketOpen(page: Page) {
  await page.waitForFunction(() =>
    ((window as unknown as Tracked).__sockets ?? []).some(
      (socket) => new URL(socket.url).pathname === "/ws/me" && socket.readyState === WebSocket.OPEN,
    ),
  );
}

async function scheduled(at: Date) {
  return Number(await fixture(["drain-scheduled", "--at", at.toISOString()]));
}

/** Sends the email notifications that are due, as of `at` (now if omitted). */
async function sendEmails(at?: Date) {
  return Number(
    await fixture(at ? ["drain-notifications", "--at", at.toISOString()] : ["drain-notifications"]),
  );
}

/** A reminder is claimed one minute after its time: inside the window, never before it. */
const after = (instant: Date, minutes: number) => new Date(instant.getTime() + minutes * 60_000);

type Mail = {
  message_id: string;
  to: string;
  subject: string;
  text: string;
  calendar: string;
  calendar_longest_line: number;
  calendar_count: number;
  attachments: (string | null)[];
  everything: string;
};

type Inspected = {
  activity: {
    id: string;
    status: string;
    schedule_version: number;
    starts_at: string;
    ends_at: string;
  };
  tasks: { kind: string; key: string; status: string; due_at: string; rsvp_id: string | null }[];
  notifications: {
    id: string;
    email: string;
    kind: string;
    channel: string;
    status: string;
    last_error: string | null;
    schedule_version: number | null;
    offset: number | null;
  }[];
  rsvps: { id: string; email: string; status: string; version: number; organiser: boolean }[];
};

async function mailOf(recipient: string) {
  return JSON.parse(await fixture(["mail", recipient])) as Mail[];
}

async function inspect(slug: string) {
  return JSON.parse(await fixture(["inspect", slug])) as Inspected;
}

const slugOf = (path: string) => path.split("/").at(-1)!;

const MYT = 8 * 3_600_000;
const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** 10:00 to 12:00 Malaysia time, on the first day that starts at least `hours` from now. */
function slot(hours: number, laterDays = 0) {
  const earliest = Date.now() + hours * 3_600_000;
  let day = new Date(earliest + MYT).toISOString().slice(0, 10);
  if (Date.parse(`${day}T10:00:00+08:00`) < earliest) day = shiftDay(day, 1);
  day = shiftDay(day, laterDays);
  const starts = new Date(`${day}T10:00:00+08:00`);
  return { day, starts, ends: new Date(starts.getTime() + 2 * 3_600_000) };
}

/** The `20270102T020000Z` form an iCalendar file uses. */
const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

/** The value of one property of an unfolded iCalendar file, or undefined. */
function property(calendar: string, name: string) {
  const line = calendar
    .split(/\r?\n/)
    .find((entry) => entry.startsWith(name + ":") || entry.startsWith(name + ";"));
  return line?.slice(line.indexOf(":") + 1);
}

const CALENDAR_FIELDS = new Set([
  "BEGIN",
  "END",
  "VERSION",
  "PRODID",
  "CALSCALE",
  "METHOD",
  "UID",
  "DTSTAMP",
  "SEQUENCE",
  "DTSTART",
  "DTEND",
  "SUMMARY",
  "URL",
  "STATUS",
]);

/** An iCalendar file with its folded lines joined, as a calendar app reads it. */
const unfold = (file: string) => file.replace(/\r?\n[ \t]/g, "");

/** The calendar page's own words in one language (the export group and its button). */
function calendarWords(locale: "en" | "zh-CN") {
  const file = resolve(root, "frontend/shared/i18n", locale, "calendar.json");
  const words = JSON.parse(readFileSync(file, "utf8")) as {
    exportOptions: string;
    download: string;
  };
  return words;
}

/** The Monday of the week a `YYYY-MM-DD` day is in. */
const monday = (day: string) =>
  shiftDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

type Venue = { name: string; address: string };

/** The same create form every exit test uses. The host must be signed in. */
async function publish(
  host: Page,
  o: {
    title: string;
    categoryId: string;
    areaId: string;
    day: string;
    venue: Venue;
    spots: number;
    waitlist: number;
  },
) {
  await host.goto("/create");
  await host.getByLabel("Activity name").fill(o.title);
  await host.getByLabel("Category").selectOption(o.categoryId);
  await host.getByLabel("Date", { exact: true }).fill(o.day);
  await host.getByLabel("Starts").fill("10:00");
  await host.getByLabel("Ends").fill("12:00");
  await host.getByLabel("Area", { exact: true }).selectOption(o.areaId);
  await host.getByLabel("Venue name").fill(o.venue.name);
  await host.getByLabel("Address", { exact: true }).fill(o.venue.address);
  await host.getByLabel("Total spots").fill(String(o.spots));
  await host.getByLabel("Minimum to go ahead").fill("2");
  await host.getByLabel("Waitlist places").fill(String(o.waitlist));
  await host.getByRole("button", { name: "Review activity" }).click();
  await host.getByRole("dialog").getByRole("button", { name: "Publish activity" }).click();
  await expect(host).toHaveURL(/\/a\/[A-Za-z0-9]{10}$/);
  return new URL(host.url()).pathname;
}

/** Saves the interface language, which is also the language of the person's emails. */
async function chooseLanguage(page: Page, locale: "zh-CN" | "ms") {
  await page.goto("/settings/language");
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes("/users/me/settings") &&
      response.request().method() === "PATCH" &&
      response.ok(),
  );
  await page.locator(`button[lang="${locale}"]`).click();
  await saved;
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
}

/** The optional-email switch in Settings (English interface). */
async function setOptionalEmails(page: Page, on: boolean) {
  await page.goto("/settings/notifications");
  const toggle = page.getByRole("switch", { name: "Optional emails" });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-checked")) !== String(on)) {
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes("/users/me/settings") &&
        response.request().method() === "PATCH" &&
        response.ok(),
    );
    await toggle.click();
    await saved;
  }
  await expect(toggle).toHaveAttribute("aria-checked", String(on));
}

async function chooseReminders(page: Page, minutes: number[]) {
  await page.getByText("Your reminders", { exact: true }).click();
  for (const offset of minutes) {
    await page.getByRole("checkbox", { name: `${offset} minutes before` }).click();
    await expect(page.getByRole("checkbox", { name: `${offset} minutes before` })).toBeChecked();
  }
}

async function cast(browser: Browser, baseURL: string, viewport = { width: 1440, height: 1200 }) {
  const run = randomBytes(4).toString("hex");
  const password = "W5! " + randomBytes(15).toString("hex");
  const contexts = await Promise.all(
    ["host", "a", "b"].map(() => browser.newContext({ baseURL, locale: "en-GB", viewport })),
  );
  await Promise.all(contexts.map(trackSockets));
  const [host, a, b] = await Promise.all(contexts.map((context) => context.newPage()));
  const { categoryId, areaId } = JSON.parse(
    await fixture(["seed", run], { ...process.env, GATHERX_W3_TEST_PASSWORD: password }),
  ) as { categoryId: string; areaId: string };
  return {
    run,
    password,
    contexts,
    host,
    a,
    b,
    categoryId,
    areaId,
    email: (actor: "host" | "a" | "b") => `w3-${run}-${actor}@example.com`,
    close: () => Promise.all(contexts.map((context) => context.close())),
  };
}

/** Everything a person or mail server can read must be free of the address and coordinates. */
function expectNoAddressOrCoordinates(mail: Mail, address: string) {
  expect(mail.everything).not.toContain(address);
  expect(mail.everything).not.toMatch(/-?\d{1,3}\.\d{4,}/);
  expect(mail.calendar).not.toMatch(/^(LOCATION|GEO)[:;]/m);
}

/**
 * One line per exit test with what must not change between runs: mail kinds, deadlines as minutes
 * before the start, UID and SEQUENCE. No ids, addresses, names or times. `run-w5-exit` compares them.
 */
function record(name: string, data: unknown) {
  console.log(`W5-RECORD ${name} ${JSON.stringify(data)}`);
}

/** The kinds of the emails a person was sent, in order. */
const sentKinds = (stored: Inspected, email: string) =>
  stored.notifications
    .filter((n) => n.email === email && n.channel === "email" && n.status === "provider_accepted")
    .map((n) => (n.offset === null ? n.kind : `${n.kind}:${n.offset}`));

test.use({ actionTimeout: 15_000 });

test("notifications: an offer arrives, the bell and the pop-up show it, accept from the pop-up", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240_000);
  if (!baseURL) throw new Error("The real-stack config needs a base URL");
  const run = randomBytes(4).toString("hex");
  const title = "W5 notify loop " + run;
  const email = (actor: string) => `w3-${run}-${actor}@example.com`;
  const password = "W5! " + randomBytes(15).toString("hex");
  const contexts = await Promise.all(
    ["host", "a", "b"].map(() =>
      browser.newContext({ baseURL, locale: "en-GB", viewport: { width: 1440, height: 1200 } }),
    ),
  );
  try {
    await Promise.all(contexts.map(trackSockets));
    const [host, a, b] = await Promise.all(contexts.map((context) => context.newPage()));
    const { categoryId, areaId } =
      await test.step("Seed three verified accounts on the test database", async () => {
        return JSON.parse(
          await fixture(["seed", run], { ...process.env, GATHERX_W3_TEST_PASSWORD: password }),
        ) as { categoryId: string; areaId: string };
      });

    const activityPath =
      await test.step("1 Host publishes a two-seat activity and holds one seat", async () => {
        await host.goto("/create");
        await signIn(host, email("host"), password);
        await expect(host).toHaveURL(/\/create$/);
        await host.getByLabel("Activity name").fill(title);
        await host.getByLabel("Category").selectOption(categoryId);
        const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
        await host.getByLabel("Date", { exact: true }).fill(day);
        await host.getByLabel("Starts").fill("20:00");
        await host.getByLabel("Ends").fill("22:00");
        await host.getByLabel("Area", { exact: true }).selectOption(areaId);
        await host.getByLabel("Venue name").fill("W5 Fixture Court " + run);
        await host.getByLabel("Address", { exact: true }).fill("18 Jalan W5 Fixture");
        await host.getByLabel("Total spots").fill("2");
        await host.getByLabel("Minimum to go ahead").fill("2");
        await host.getByLabel("Waitlist places").fill("2");
        await host.getByRole("button", { name: "Review activity" }).click();
        await host.getByRole("dialog").getByRole("button", { name: "Publish activity" }).click();
        await expect(host).toHaveURL(/\/a\/[A-Za-z0-9]{10}$/);
        return new URL(host.url()).pathname;
      });

    await test.step("2 A takes the second seat; B waits on the waitlist", async () => {
      await a.goto(activityPath);
      await signIn(a, email("a"), password);
      await place(a).getByRole("button", { name: "Join activity" }).click();
      await chooseLevel(a, "Join activity");
      await expect(place(a).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await b.goto(activityPath);
      await signIn(b, email("b"), password);
      await place(b).getByRole("button", { name: "Join waitlist" }).click();
      await chooseLevel(b, "Join waitlist");
      await expect(place(b).getByText(/You're on the waitlist . #1/)).toBeVisible();
    });

    await test.step("3 B waits on the home page: no pop-up, nothing on the bell", async () => {
      // The request for upcoming RSVPs comes after the first screen, not with it.
      const asked = b.waitForRequest(/\/users\/me\/rsvps\?.*upcoming=true.*limit=100/);
      await b.goto("/");
      await expect(b.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await asked;
      await socketOpen(b);
      await expect(bell(b)).not.toContainText("unread");
      await expect(b.getByRole("dialog")).toHaveCount(0);
    });

    await test.step("4 A leaves: B's bell and pop-up show the offer within a second", async () => {
      await a.goto(activityPath);
      await place(a).getByRole("button", { name: "Leave activity" }).click();
      await a
        .getByRole("dialog", { name: "Leave this activity?" })
        .getByRole("button", { name: "Leave activity" })
        .click();
      await expect(place(a).getByRole("button", { name: "Join waitlist" })).toBeVisible();
      // With no worker the offer is only in the outbox, so B has seen nothing yet.
      await expect(b.getByRole("dialog")).toHaveCount(0);
      await drain();
      await expect(bell(b)).toContainText("1 unread", LIVE);
      const popup = b.getByRole("dialog", { name: "A spot is waiting for you" });
      await expect(popup).toBeVisible(LIVE);
      await expect(popup).toContainText(title);
      await expect(popup).toContainText("Held for you until");
    });

    await test.step("5 B accepts from the pop-up and is in", async () => {
      const popup = b.getByRole("dialog", { name: "A spot is waiting for you" });
      await popup.getByRole("button", { name: "Accept" }).click();
      await expect(popup).toBeHidden();
      await expect(b.getByText("You're in. See you there.").first()).toBeVisible();
      await b.goto(activityPath);
      await expect(place(b).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await b.goto("/");
      // The offer is taken: the pop-up does not come back.
      await expect(b.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await b.waitForTimeout(2_500);
      await expect(b.getByRole("dialog")).toHaveCount(0);
    });

    await test.step("6 The center lists the offer as no longer open; a second browser agrees on read state", async () => {
      await b.goto("/notifications");
      const offer = b
        .getByRole("listitem")
        .filter({ hasText: `A spot opened up for you in ${title}` });
      await expect(offer).toContainText("This offer is no longer open.");
      await expect(offer.getByRole("button")).toHaveCount(0);
      await expect(offer).toContainText("Unread");
      await expect(b.getByRole("main").getByRole("status").first()).toHaveText("1 unread");

      // The same account in a second browser reads everything.
      const second = await browser.newContext({ baseURL, locale: "en-GB" });
      try {
        const b2 = await second.newPage();
        await b2.goto("/notifications");
        await signIn(b2, email("b"), password);
        await expect(b2.getByRole("main").getByRole("status").first()).toHaveText("1 unread");
        await b2.getByRole("button", { name: "Mark all as read" }).click();
        await expect(b2.getByRole("main").getByRole("status").first()).toHaveText(
          "You're all caught up",
        );
        // The first one reads the list again when it is looked at.
        await b.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
        await expect(b.getByRole("main").getByRole("status").first()).toHaveText(
          "You're all caught up",
        );
        await expect(bell(b)).not.toContainText("unread");
      } finally {
        await second.close();
      }
    });

    await test.step("7 After a reload the list is still there, and the host's own list is its own", async () => {
      await b.reload();
      await expect(
        b.getByRole("listitem").filter({ hasText: `A spot opened up for you in ${title}` }),
      ).toBeVisible();
      // The host got no offer: only B's own notifications are B's.
      await host.goto("/notifications");
      await expect(host.getByText(`A spot opened up for you in ${title}`)).toHaveCount(0);
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("exit 1-2: confirmation emails with a calendar file, then a moved event replaces the reminders", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(420_000);
  if (!baseURL) throw new Error("The real-stack config needs a base URL");
  const c = await cast(browser, baseURL);
  const { host, a, b } = c;
  const title = "W5 exit moves " + c.run;
  const venue = { name: "W5 Exit Court " + c.run, address: "77 Lorong Rahsia " + c.run };
  const first = slot(32);
  const moved = slot(32, 3);
  let path = "";
  try {
    await test.step("1 Host publishes a future activity with a waitlist and a venue address", async () => {
      await host.goto("/create");
      await signIn(host, c.email("host"), c.password);
      await expect(host).toHaveURL(/\/create$/);
      path = await publish(host, {
        title,
        categoryId: c.categoryId,
        areaId: c.areaId,
        day: first.day,
        venue,
        spots: 3,
        waitlist: 2,
      });
    });

    await test.step("2 A and B join; A picks two reminders; each saves a language", async () => {
      await a.goto(path);
      await signIn(a, c.email("a"), c.password);
      await place(a).getByRole("button", { name: "Join activity" }).click();
      await chooseLevel(a, "Join activity");
      await expect(place(a).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await chooseReminders(a, [180, 60]);
      await chooseLanguage(a, "zh-CN");
      await b.goto(path);
      await signIn(b, c.email("b"), c.password);
      await place(b).getByRole("button", { name: "Join activity" }).click();
      await chooseLevel(b, "Join activity");
      await expect(place(b).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await chooseLanguage(b, "ms");
    });

    const link = `${baseURL}${path}`;
    const info =
      await test.step("3 The confirmation emails: language, link, time and an .ics file", async () => {
        await drain();
        await sendEmails();
        const [mailA] = await mailOf(c.email("a")).then(
          (list) => (expect(list).toHaveLength(1), list),
        );
        const [mailB] = await mailOf(c.email("b")).then(
          (list) => (expect(list).toHaveLength(1), list),
        );
        expect(mailA.subject).toBe(`已确认参加：${title}`);
        expect(mailB.subject).toBe(`Anda disahkan: ${title}`);
        const when = `${first.day} 10:00–12:00 (UTC+8)`;
        for (const mail of [mailA, mailB]) {
          expect(mail.text).toContain(link);
          expect(mail.text).toContain(when);
          expect(mail.attachments).toEqual(["gatherx.ics"]);
          expect(mail.calendar_count).toBe(1);
          expect(mail.calendar_longest_line).toBeLessThanOrEqual(75);
          expectNoAddressOrCoordinates(mail, venue.address);
          const names = mail.calendar
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => line.split(/[:;]/)[0]);
          expect(names.every((name) => CALENDAR_FIELDS.has(name))).toBe(true);
          expect(property(mail.calendar, "SEQUENCE")).toBe("1");
          expect(property(mail.calendar, "DTSTART")).toBe(stamp(first.starts));
          expect(property(mail.calendar, "DTEND")).toBe(stamp(first.ends));
          expect(property(mail.calendar, "SUMMARY")).toBe(title);
          expect(property(mail.calendar, "URL")).toBe(link);
        }
        const stored = await inspect(slugOf(path));
        const row = stored.notifications.find(
          (n) => n.email === c.email("a") && n.channel === "email" && n.kind === "rsvp_confirmed",
        );
        expect(row?.status).toBe("provider_accepted");
        expect(mailA.message_id).toBe(`<${row!.id}@localhost>`);
        expect(property(mailA.calendar, "UID")).toBe(`${stored.activity.id}@localhost`);
        expect(mailA.text).toContain("你在“" + title + "”中的名额已确认");
        expect(mailB.text).toContain("Tempat anda dalam");
        return stored;
      });

    const seatA = info.rsvps.find((seat) => seat.email === c.email("a"))!;
    const seatB = info.rsvps.find((seat) => seat.email === c.email("b"))!;
    const dueAt = (starts: Date, minutes: number) => starts.getTime() - minutes * 60_000;
    const reminderTasks = (stored: Inspected, rsvp: string) =>
      stored.tasks.filter((task) => task.rsvp_id === rsvp && task.kind !== "offer_expiry");

    const original =
      await test.step("4 The original reminder tasks sit at their exact deadlines", async () => {
        const mine = reminderTasks(info, seatA.id).map((task) => [
          task.key,
          task.status,
          Date.parse(task.due_at),
        ]);
        expect(mine).toEqual(
          expect.arrayContaining([
            [`${seatA.id}:t24_standard:1`, "pending", dueAt(first.starts, 24 * 60)],
            [`${seatA.id}:t2_standard:1`, "pending", dueAt(first.starts, 120)],
            [`${seatA.id}:user_reminder:180:1`, "pending", dueAt(first.starts, 180)],
            [`${seatA.id}:user_reminder:60:1`, "pending", dueAt(first.starts, 60)],
          ]),
        );
        expect(
          reminderTasks(info, seatB.id)
            .map((task) => task.kind)
            .sort(),
        ).toEqual(["t24_standard", "t2_standard"]);
        return reminderTasks(info, seatA.id).map((task) => task.key);
      });

    await test.step("5 Host moves the event three days later", async () => {
      await host.goto(path + "/manage");
      await host.getByLabel("Date", { exact: true }).fill(moved.day);
      await host.getByRole("button", { name: "Save changes" }).click();
      await expect(host.getByText("Activity updated.")).toBeVisible();
      await drain();
      await sendEmails();
      const stored = await inspect(slugOf(path));
      expect(stored.activity.schedule_version).toBe(2);
      expect(Date.parse(stored.activity.starts_at)).toBe(moved.starts.getTime());
      const byKey = new Map(stored.tasks.map((task) => [task.key, task]));
      for (const key of original) expect(byKey.get(key)?.status, key).toBe("cancelled");
      const now = reminderTasks(stored, seatA.id)
        .filter((task) => task.status === "pending")
        .map((task) => [task.key, Date.parse(task.due_at)]);
      expect(now).toEqual(
        expect.arrayContaining([
          [`${seatA.id}:t24_standard:2`, dueAt(moved.starts, 24 * 60)],
          [`${seatA.id}:t2_standard:2`, dueAt(moved.starts, 120)],
          [`${seatA.id}:user_reminder:180:2`, dueAt(moved.starts, 180)],
          [`${seatA.id}:user_reminder:60:2`, dueAt(moved.starts, 60)],
        ]),
      );
    });

    await test.step("6 The change email carries the same event with a higher SEQUENCE", async () => {
      for (const [who, subject] of [
        ["a", `你的预订有变化：${title}`],
        ["b", `Tempahan anda berubah: ${title}`],
      ] as const) {
        const list = await mailOf(c.email(who));
        expect(list).toHaveLength(2);
        const [confirmation, change] = list;
        expect(change.subject).toBe(subject);
        expect(property(change.calendar, "UID")).toBe(property(confirmation.calendar, "UID"));
        expect(Number(property(change.calendar, "SEQUENCE"))).toBeGreaterThan(
          Number(property(confirmation.calendar, "SEQUENCE")),
        );
        expect(property(change.calendar, "DTSTART")).toBe(stamp(moved.starts));
        expect(property(change.calendar, "DTEND")).toBe(stamp(moved.ends));
        expectNoAddressOrCoordinates(change, venue.address);
      }
    });

    await test.step("6b The calendar shows the moved event at Malaysia time, and its .ics matches the change email", async () => {
      const change = (await mailOf(c.email("a")))[1];
      const downloads: string[] = [];
      // Each person opens the calendar from New York, so a Malaysia time on screen is not the
      // browser's own. The host reads English, A reads the Chinese interface they saved.
      for (const [who, locale] of [
        ["host", "en"],
        ["a", "zh-CN"],
      ] as const) {
        const words = calendarWords(locale);
        const context = await browser.newContext({
          baseURL,
          locale: "en-GB",
          timezoneId: "America/New_York",
          viewport: { width: 1440, height: 1200 },
        });
        try {
          const page = await context.newPage();
          await page.goto(`/calendar?view=week&date=${moved.day}`);
          await signIn(page, c.email(who), c.password);
          await expect(page).toHaveURL(/\/calendar\?view=week/);
          const grid = page.locator(".gatherx-calendar");
          await expect(grid.getByText(title)).toBeVisible();
          await expect(grid.getByText("10:00", { exact: true })).toBeVisible();
          // The event is there once, not also on the old date. The old week is a different page only
          // when the two dates fall in different weeks (weeks start on Monday).
          await expect(grid.getByText(title)).toHaveCount(1);
          if (monday(first.day) !== monday(moved.day)) {
            await page.goto(`/calendar?view=week&date=${first.day}`);
            await expect(page.locator(".gatherx-calendar").getByText(title)).toHaveCount(0);
            await page.goto(`/calendar?view=week&date=${moved.day}`);
          }
          await page.locator(".gatherx-calendar").getByText(title).click();
          const exports = page.getByRole("group", { name: words.exportOptions });
          await expect(exports).toContainText(title);
          await expect(exports).toContainText("10:00");
          await expect(exports).toContainText("12:00");
          const [download] = await Promise.all([
            page.waitForEvent("download"),
            exports.getByRole("button", { name: words.download }).click(),
          ]);
          expect(await download.failure()).toBeNull();
          downloads.push(readFileSync(await download.path(), "utf8"));
        } finally {
          await context.close();
        }
      }
      for (const file of downloads) {
        const calendar = unfold(file);
        // The same event the change email carries; only the stamp differs.
        for (const name of ["UID", "SEQUENCE", "DTSTART", "DTEND", "SUMMARY", "URL"]) {
          expect(property(calendar, name), name).toBe(property(change.calendar, name));
        }
        expect(property(calendar, "SEQUENCE")).toBe("2");
        expect(property(calendar, "DTSTART")).toBe(stamp(moved.starts));
        expect(property(calendar, "DTEND")).toBe(stamp(moved.ends));
        const names = calendar
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => line.split(/[:;]/)[0]);
        expect(names.every((name) => CALENDAR_FIELDS.has(name))).toBe(true);
        expect(calendar).not.toMatch(/^(LOCATION|GEO)[:;]/m);
        expect(calendar).not.toContain(venue.address);
        expect(calendar).not.toMatch(/-?\d{1,3}\.\d{4,}/);
        expect(
          Math.max(...file.split(/\r?\n/).map((line) => Buffer.byteLength(line))),
        ).toBeLessThanOrEqual(75);
      }
    });

    await test.step("6c Someone with no place in the activity cannot export it", async () => {
      const other = c.run + "o";
      await fixture(["seed", other], { ...process.env, GATHERX_W3_TEST_PASSWORD: c.password });
      const context = await browser.newContext({ baseURL, locale: "en-GB" });
      try {
        const page = await context.newPage();
        await page.goto("/login");
        await signIn(page, `w3-${other}-a@example.com`, c.password);
        await expect(page).not.toHaveURL(/\/login/);
        const response = await page.request.get(`/api/v1/activities/${slugOf(path)}/ics`);
        expect([403, 404]).toContain(response.status());
        expect(await response.text()).not.toContain("BEGIN:VCALENDAR");
      } finally {
        await context.close();
      }
    });

    await test.step("7 Past the old deadlines nothing is sent for the old schedule", async () => {
      const beforeOldStart = after(first.starts, -1);
      await scheduled(beforeOldStart);
      await drain(0);
      await sendEmails(beforeOldStart);
      const stored = await inspect(slugOf(path));
      const reminders = stored.notifications.filter((n) =>
        ["t24_standard", "t2_standard", "user_reminder"].includes(n.kind),
      );
      expect(reminders).toEqual([]);
      expect(await mailOf(c.email("a"))).toHaveLength(2);
    });

    await test.step("8 At the new thresholds each reminder goes out once", async () => {
      const thresholds: [number, string, string][] = [
        [24 * 60, "t24_standard", ""],
        [180, "user_reminder", "180"],
        [120, "t2_standard", ""],
        [60, "user_reminder", "60"],
      ];
      for (const [minutes] of thresholds) {
        const instant = after(new Date(moved.starts.getTime() - minutes * 60_000), 1);
        await scheduled(instant);
        await drain(0);
        await sendEmails(instant);
      }
      const stored = await inspect(slugOf(path));
      const sent = (who: "a" | "b", kind: string, offset: number | null) =>
        stored.notifications.filter(
          (n) =>
            n.email === c.email(who) &&
            n.kind === kind &&
            n.offset === offset &&
            n.schedule_version === 2,
        );
      for (const [kind, offset] of [
        ["t24_standard", null],
        ["t2_standard", null],
        ["user_reminder", 180],
        ["user_reminder", 60],
      ] as const) {
        const rows = sent("a", kind, offset);
        expect(
          rows.filter((n) => n.channel === "email").map((n) => n.status),
          `${kind} ${offset}`,
        ).toEqual(["provider_accepted"]);
        expect(
          rows.filter((n) => n.channel === "in_app"),
          `${kind} ${offset} in-app`,
        ).toHaveLength(1);
      }
      expect(sent("b", "t24_standard", null).filter((n) => n.channel === "email")).toHaveLength(1);
      expect(sent("b", "user_reminder", 180)).toEqual([]);
      const subjects = (await mailOf(c.email("a"))).map((mail) => mail.subject);
      expect(subjects).toEqual([
        `已确认参加：${title}`,
        `你的预订有变化：${title}`,
        `明天的活动：${title}`,
        `你的自选提醒：${title}`,
        `即将开始：${title}`,
        `你的自选提醒：${title}`,
      ]);
      expect((await mailOf(c.email("b"))).map((mail) => mail.subject)).toEqual([
        `Anda disahkan: ${title}`,
        `Tempahan anda berubah: ${title}`,
        `Esok: ${title}`,
        `Bermula tidak lama lagi: ${title}`,
      ]);
      const mails = await mailOf(c.email("a"));
      record("exit 1-2", {
        sent: { a: sentKinds(stored, c.email("a")), b: sentKinds(stored, c.email("b")) },
        deadlinesBeforeStart: stored.tasks
          .filter((task) => task.rsvp_id === seatA.id && task.key.endsWith(":2"))
          .map((task) => [
            task.kind,
            Math.round((moved.starts.getTime() - Date.parse(task.due_at)) / 60_000),
            task.status,
          ])
          .sort(),
        uidKept: property(mails[0].calendar, "UID") === property(mails[1].calendar, "UID"),
        sequences: [
          property(mails[0].calendar, "SEQUENCE"),
          property(mails[1].calendar, "SEQUENCE"),
        ],
        lines: Math.max(...mails.map((mail) => mail.calendar_longest_line)) <= 75,
      });
    });
  } finally {
    await c.close();
  }
});

test("exit 3: with optional emails off, only the optional ones stop", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(480_000);
  if (!baseURL) throw new Error("The real-stack config needs a base URL");
  const c = await cast(browser, baseURL);
  const { host, a } = c;
  const run = c.run;
  const venue = { name: "W5 Exit Court " + run, address: "55 Lorong Rahsia " + run };
  const moved = slot(32, 4);
  const reason = "Court flooded " + run;
  const titles = {
    changed: "W5 exit changed " + run,
    removed: "W5 exit removal " + run,
    cancelled: "W5 exit cancel " + run,
  };
  const paths = { changed: "", removed: "", cancelled: "" };
  try {
    await test.step("1 Host publishes three activities on three days; A turns optional emails off", async () => {
      await host.goto("/create");
      await signIn(host, c.email("host"), c.password);
      await expect(host).toHaveURL(/\/create$/);
      for (const [key, laterDays] of [
        ["changed", 0],
        ["removed", 1],
        ["cancelled", 2],
      ] as const) {
        paths[key] = await publish(host, {
          title: titles[key],
          categoryId: c.categoryId,
          areaId: c.areaId,
          day: slot(32, laterDays).day,
          // A venue name that was used before brings its saved address back, read-only.
          venue: { name: `${venue.name} ${key}`, address: `${venue.address} ${key}` },
          spots: 3,
          waitlist: 1,
        });
      }
      await a.goto("/login");
      await signIn(a, c.email("a"), c.password);
      await expect(a).not.toHaveURL(/\/login/);
      await setOptionalEmails(a, false);
    });

    await test.step("2 A joins all three and picks a reminder; the confirmations are held back", async () => {
      for (const key of ["changed", "removed", "cancelled"] as const) {
        await a.goto(paths[key]);
        await place(a).getByRole("button", { name: "Join activity" }).click();
        await chooseLevel(a, "Join activity");
        await expect(place(a).getByRole("button", { name: "Leave activity" })).toBeVisible();
      }
      await a.goto(paths.changed);
      await chooseReminders(a, [60]);
      await drain();
      await sendEmails();
      expect(await mailOf(c.email("a"))).toEqual([]);
      for (const key of ["changed", "removed", "cancelled"] as const) {
        const stored = await inspect(slugOf(paths[key]));
        const rows = stored.notifications.filter(
          (n) => n.email === c.email("a") && n.kind === "rsvp_confirmed",
        );
        expect(
          rows.filter((n) => n.channel === "email").map((n) => [n.status, n.last_error]),
        ).toEqual([["cancelled", "email_opt_out"]]);
        expect(rows.filter((n) => n.channel === "in_app")).toHaveLength(1);
      }
    });

    await test.step("3 Host changes the time, then the place: both emails still arrive", async () => {
      await host.goto(paths.changed + "/manage");
      await host.getByLabel("Date", { exact: true }).fill(moved.day);
      await host.getByRole("button", { name: "Save changes" }).click();
      await expect(host.getByText("Activity updated.")).toBeVisible();
      await drain();
      await sendEmails();
      await host.getByLabel("Venue name").fill("W5 Exit Hall " + run);
      await host.getByLabel("Address", { exact: true }).fill("66 Lorong Rahsia " + run);
      await host.getByRole("button", { name: "Save changes" }).click();
      await expect(host.getByText("Activity updated.")).toBeVisible();
      await drain();
      await sendEmails();
      const list = await mailOf(c.email("a"));
      expect(list.map((mail) => mail.subject)).toEqual([
        `Your booking changed: ${titles.changed}`,
        `The place changed: ${titles.changed}`,
      ]);
      for (const mail of list) {
        expectNoAddressOrCoordinates(mail, venue.address);
        expectNoAddressOrCoordinates(mail, "66 Lorong Rahsia " + run);
      }
      expect(property(list[0].calendar, "DTSTART")).toBe(stamp(moved.starts));
      expect(list[1].attachments).toEqual([]);
    });

    await test.step("4 Host removes A from one activity and cancels another: both emails arrive", async () => {
      await host.goto(paths.removed + "/manage");
      await host.getByRole("tab", { name: "RSVPs" }).click();
      await host.getByRole("button", { name: "Remove W3 Player A" }).click();
      await host.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
      await expect(host.getByText("Withdrawn", { exact: true })).toBeVisible();
      await host.goto(paths.cancelled + "/manage");
      await host.getByRole("button", { name: "Cancel activity" }).click();
      const dialog = host.getByRole("dialog", { name: "Cancel activity" });
      await dialog.getByLabel("Reason").fill(reason);
      await dialog.getByRole("button", { name: "Cancel for everyone" }).click();
      await expect(host.getByText("Activity cancelled.")).toBeVisible();
      await drain();
      await sendEmails();
      const subjects = (await mailOf(c.email("a"))).map((mail) => mail.subject);
      expect(subjects).toContain(`You were removed: ${titles.removed}`);
      expect(subjects).toContain(`Cancelled: ${titles.cancelled}`);
      const cancelled = (await mailOf(c.email("a"))).find((mail) =>
        mail.subject.startsWith("Cancelled"),
      )!;
      expect(cancelled.everything).not.toContain(reason);
    });

    await test.step("5 The standard T-24h and T-2h reminders arrive; the chosen one is held back", async () => {
      for (const minutes of [24 * 60, 120, 60]) {
        const instant = after(new Date(moved.starts.getTime() - minutes * 60_000), 1);
        await scheduled(instant);
        await drain(0);
        await sendEmails(instant);
      }
      const stored = await inspect(slugOf(paths.changed));
      const mine = stored.notifications.filter(
        (n) => n.email === c.email("a") && n.schedule_version === 3,
      );
      const channel = (kind: string, name: string) =>
        mine.filter((n) => n.kind === kind && n.channel === name);
      expect(channel("t24_standard", "email").map((n) => n.status)).toEqual(["provider_accepted"]);
      expect(channel("t2_standard", "email").map((n) => n.status)).toEqual(["provider_accepted"]);
      expect(channel("user_reminder", "email").map((n) => [n.status, n.last_error])).toEqual([
        ["cancelled", "email_opt_out"],
      ]);
      expect(channel("user_reminder", "in_app")).toHaveLength(1);
      const subjects = (await mailOf(c.email("a"))).map((mail) => mail.subject);
      expect(subjects).toContain(`Tomorrow: ${titles.changed}`);
      expect(subjects).toContain(`Starting soon: ${titles.changed}`);
      expect(subjects.some((subject) => subject.startsWith("Your reminder"))).toBe(false);
      expect(subjects.some((subject) => subject.startsWith("You are in"))).toBe(false);
      const held = (await Promise.all(Object.values(paths).map((path) => inspect(slugOf(path)))))
        .flatMap((stored) => stored.notifications)
        .filter(
          (n) => n.email === c.email("a") && n.channel === "email" && n.status === "cancelled",
        );
      record("exit 3", {
        sent: sentKinds(stored, c.email("a")),
        mailKinds: subjects.length,
        held: held.map((n) => [n.kind, n.last_error]).sort(),
      });
    });
  } finally {
    await c.close();
  }
});

test("exit 4: the offer email arrives with email off, and its link only shows the offer until Accept", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(300_000);
  if (!baseURL) throw new Error("The real-stack config needs a base URL");
  const c = await cast(browser, baseURL);
  const { host, a, b } = c;
  const title = "W5 exit offer " + c.run;
  const venue = { name: "W5 Exit Court " + c.run, address: "44 Lorong Rahsia " + c.run };
  const opening = slot(32);
  let path = "";
  const fresh = await browser.newContext({
    baseURL,
    locale: "en-GB",
    viewport: { width: 1440, height: 1200 },
  });
  try {
    await test.step("1 Host holds one of two seats; A takes the other; B waits with optional emails off", async () => {
      await host.goto("/create");
      await signIn(host, c.email("host"), c.password);
      await expect(host).toHaveURL(/\/create$/);
      path = await publish(host, {
        title,
        categoryId: c.categoryId,
        areaId: c.areaId,
        day: opening.day,
        venue,
        spots: 2,
        waitlist: 2,
      });
      await a.goto(path);
      await signIn(a, c.email("a"), c.password);
      await place(a).getByRole("button", { name: "Join activity" }).click();
      await chooseLevel(a, "Join activity");
      await expect(place(a).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await b.goto(path);
      await signIn(b, c.email("b"), c.password);
      await place(b).getByRole("button", { name: "Join waitlist" }).click();
      await chooseLevel(b, "Join waitlist");
      await expect(place(b).getByText(/You're on the waitlist . #1/)).toBeVisible();
      await setOptionalEmails(b, false);
    });

    const offer =
      await test.step("2 A leaves: B still gets the offer email, with the plain ?offer=1 link", async () => {
        await a.goto(path);
        await place(a).getByRole("button", { name: "Leave activity" }).click();
        await a
          .getByRole("dialog", { name: "Leave this activity?" })
          .getByRole("button", { name: "Leave activity" })
          .click();
        await expect(place(a).getByRole("button", { name: "Join waitlist" })).toBeVisible();
        await drain();
        await sendEmails();
        const list = await mailOf(c.email("b"));
        expect(list.map((mail) => mail.subject)).toEqual([`A place opened up: ${title}`]);
        const link = `${baseURL}${path}?offer=1`;
        expect(list[0].text).toContain(link);
        expect(list[0].attachments).toEqual([]);
        expectNoAddressOrCoordinates(list[0], venue.address);
        const found = list[0].text.match(/https?:\/\/\S+\?offer=1/)?.[0];
        expect(found).toBe(link);
        const stored = await inspect(slugOf(path));
        const seat = stored.rsvps.find((entry) => entry.email === c.email("b"))!;
        expect(seat.status).toBe("offered");
        expect(
          stored.notifications
            .filter(
              (n) => n.email === c.email("b") && n.kind === "rsvp_offer" && n.channel === "email",
            )
            .map((n) => n.status),
        ).toEqual(["provider_accepted"]);
        return { link: found!, version: seat.version };
      });

    await test.step("3 B turns optional emails back on in the first browser", async () => {
      // B holds an offer now, so the pop-up comes up on any page but the activity's own. Close it.
      await b.goto("/settings/notifications");
      const popup = b.getByRole("dialog", { name: "A spot is waiting for you" });
      await expect(popup).toBeVisible();
      await popup.getByRole("button", { name: "Not now" }).click();
      await expect(popup).toBeHidden();
      await setOptionalEmails(b, true);
    });

    const page = await fresh.newPage();
    await test.step("4 The literal link in a signed-out browser asks for sign-in and comes back to the offer card", async () => {
      await page.goto(offer.link);
      await expect(page.getByRole("heading", { name: "Sign in to GatherX" })).toBeVisible();
      await signIn(page, c.email("b"), c.password);
      await expect(page).toHaveURL(new RegExp(`${path}\\?offer=1$`));
      const card = page.getByRole("region", { name: "A spot is being held for you" });
      await expect(card).toBeVisible();
      await expect(card).toContainText("Reserved until");
    });

    await test.step("5 Opening the link accepted nothing: the booking is still an offer", async () => {
      await page.waitForTimeout(1_500);
      const stored = await inspect(slugOf(path));
      const seat = stored.rsvps.find((entry) => entry.email === c.email("b"))!;
      expect([seat.status, seat.version]).toEqual(["offered", offer.version]);
    });

    await test.step("6 Pressing Accept confirms the booking and its confirmation email follows", async () => {
      await page
        .getByRole("region", { name: "A spot is being held for you" })
        .getByRole("button", { name: /Accept/ })
        .click();
      await expect(page.getByText("You're in. See you there.").first()).toBeVisible();
      const stored = await inspect(slugOf(path));
      expect(stored.rsvps.find((entry) => entry.email === c.email("b"))?.status).toBe("confirmed");
      await drain();
      await sendEmails();
      const list = await mailOf(c.email("b"));
      expect(list.map((mail) => mail.subject)).toEqual([
        `A place opened up: ${title}`,
        `You are in: ${title}`,
      ]);
      const confirmation = list[1];
      expect(confirmation.attachments).toEqual(["gatherx.ics"]);
      expect(property(confirmation.calendar, "DTSTART")).toBe(stamp(opening.starts));
      expect(property(confirmation.calendar, "SEQUENCE")).toBe("1");
      expectNoAddressOrCoordinates(confirmation, venue.address);
      const stored2 = await inspect(slugOf(path));
      record("exit 4", {
        sent: sentKinds(stored2, c.email("b")),
        sequence: property(confirmation.calendar, "SEQUENCE"),
      });
    });
  } finally {
    await fresh.close();
    await c.close();
  }
});

test("exit 5: the bell and the open list follow the real socket, and a dropped connection catches up", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(300_000);
  if (!baseURL) throw new Error("The real-stack config needs a base URL");
  const c = await cast(browser, baseURL);
  const { host, b } = c;
  const title = "W5 exit live " + c.run;
  const venue = { name: "W5 Exit Court " + c.run, address: "33 Lorong Rahsia " + c.run };
  const opening = slot(32);
  const later = slot(32, 3);
  let path = "";
  const unreadFromApi = (page: Page) =>
    page.evaluate(async () => {
      const response = await fetch("/api/v1/notifications?limit=1", { credentials: "same-origin" });
      return ((await response.json()) as { unread_count: number }).unread_count;
    });
  const rowFor = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });
  const summary = (page: Page) => page.getByRole("main").getByRole("status").first();
  try {
    await test.step("1 B joins an activity and opens the notification center", async () => {
      await host.goto("/create");
      await signIn(host, c.email("host"), c.password);
      await expect(host).toHaveURL(/\/create$/);
      path = await publish(host, {
        title,
        categoryId: c.categoryId,
        areaId: c.areaId,
        day: opening.day,
        venue,
        spots: 3,
        waitlist: 1,
      });
      await b.goto(path);
      await signIn(b, c.email("b"), c.password);
      await place(b).getByRole("button", { name: "Join activity" }).click();
      await chooseLevel(b, "Join activity");
      await expect(place(b).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await b.goto("/notifications");
      await socketOpen(b);
      await expect(summary(b)).toHaveText("You're all caught up");
      await b.evaluate(() => Reflect.set(window, "__samePage", "yes"));
    });

    await test.step("2 The confirmation arrives on the open page within a second of the drain, no reload", async () => {
      await drain();
      await expect(bell(b)).toContainText("1 unread", LIVE);
      await expect(summary(b)).toHaveText("1 unread", LIVE);
      await expect(rowFor(b, `You're in for ${title}.`)).toBeVisible(LIVE);
      expect(await unreadFromApi(b)).toBe(1);
    });

    await test.step("3 A place change arrives the same way", async () => {
      await host.goto(path + "/manage");
      await host.getByLabel("Venue name").fill("W5 Exit Hall " + c.run);
      await host.getByLabel("Address", { exact: true }).fill("22 Lorong Rahsia " + c.run);
      await host.getByRole("button", { name: "Save changes" }).click();
      await expect(host.getByText("Activity updated.")).toBeVisible();
      await drain();
      await expect(bell(b)).toContainText("2 unread", LIVE);
      await expect(rowFor(b, `The place for ${title} changed.`)).toBeVisible(LIVE);
      expect(await unreadFromApi(b)).toBe(2);
    });

    await test.step("4 B loses the connection while a schedule change is made: nothing arrives", async () => {
      await c.contexts[2].setOffline(true);
      await host.goto(path + "/manage");
      await host.getByLabel("Date", { exact: true }).fill(later.day);
      await host.getByRole("button", { name: "Save changes" }).click();
      await expect(host.getByText("Activity updated.")).toBeVisible();
      await drain();
      // The page notices a dead connection by its heartbeat (a ping every 20 s, 8 s to answer), as in
      // W4's 30 seconds offline. Until it does, nothing reaches it.
      await b.waitForTimeout(35_000);
      await expect(bell(b)).toContainText("2 unread");
      expect(
        await b.evaluate(() =>
          (Reflect.get(window, "__sockets") as WebSocket[]).some(
            (socket) =>
              new URL(socket.url).pathname === "/ws/me" && socket.readyState === WebSocket.OPEN,
          ),
        ),
      ).toBe(false);
      await expect(rowFor(b, `The schedule for ${title} changed.`)).toHaveCount(0);
    });

    await test.step("5 When the real socket reconnects, the missing row and the count appear once, without a refresh", async () => {
      const opened = () =>
        b.evaluate(() => (Reflect.get(window, "__sockets") as WebSocket[]).length);
      const known = await opened();
      await c.contexts[2].setOffline(false);
      await b.waitForFunction(
        (from) => {
          const sockets = Reflect.get(window, "__sockets") as WebSocket[];
          return sockets
            .slice(from)
            .some(
              (socket) =>
                new URL(socket.url).pathname === "/ws/me" && socket.readyState === WebSocket.OPEN,
            );
        },
        known,
        { timeout: 30_000 },
      );
      await expect(bell(b)).toContainText("3 unread", { timeout: 20_000 });
      await expect(rowFor(b, `The schedule for ${title} changed.`)).toHaveCount(1);
      await expect(summary(b)).toHaveText("3 unread");
      expect(await b.evaluate(() => Reflect.get(window, "__samePage"))).toBe("yes");
      expect(await unreadFromApi(b)).toBe(3);
      // Each of the three is in the list once: the catch-up added the missing row, no duplicates.
      for (const text of [`You're in for ${title}.`, `The place for ${title} changed.`]) {
        await expect(rowFor(b, text)).toHaveCount(1);
      }
      record("exit 5", { unreadAfterCatchUp: await unreadFromApi(b), samePage: true });
    });
  } finally {
    await c.close();
  }
});
