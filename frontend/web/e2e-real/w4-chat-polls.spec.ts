import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { newPlace, pickDay, openPart } from "../e2e/create-form";

/** The Sports category asks a level (PR 6): choose one in the dialog and confirm. */
async function chooseLevel(page: Page, confirm: string, level = "Beginner") {
  const dialog = page.getByRole("dialog", { name: "Your level" });
  await dialog.getByRole("radio", { name: level }).check();
  await dialog.getByRole("button", { name: confirm }).click();
}

// The W4 browser exit: three people, one activity, the real API, PostgreSQL and Redis. No worker
// runs, so every action that goes through the outbox (a message, a notice, a vote count, the
// RSVP consumer) is followed by the `drain-outbox` fixture, as W3 follows an email with
// `drain-email`. The 1 second of the roadmap is counted from the end of the drain.
const root = resolve(import.meta.dirname, "../../..");
const runCommand = promisify(execFile);
const LIVE = { timeout: 1_000 };
const QUESTION = "Where do we eat?";
const FIRST = "Nasi lemak";
const SECOND = "<i>Roti</i> canai";
const THIRD = "Teh tarik";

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

/** Runs everything in the outbox, so the live events and the RSVP consumer have happened. */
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

function option(page: Page, label: string, votes: number) {
  return page.getByRole("radio", { name: new RegExp(`${escape(label)}.*${votes} votes`) });
}

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type Tracked = { __sockets?: WebSocket[] };

/**
 * Keeps every WebSocket a page opens, from before the page's own scripts run. Playwright reports
 * a socket when it is created but has no event for "open", and a person who opens the room after
 * the sender has sent reads the message over REST, which is right and proves nothing about live
 * delivery. So a test that means to check live delivery waits with `socketOpen` first.
 */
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

/** Resolves once the page's /ws/me connection is open; no fixed wait. */
async function socketOpen(page: Page) {
  await page.waitForFunction(() =>
    ((window as unknown as Tracked).__sockets ?? []).some(
      (socket) => new URL(socket.url).pathname === "/ws/me" && socket.readyState === WebSocket.OPEN,
    ),
  );
}

async function openRoom(page: Page, slug: string) {
  await page.goto("/chat/" + slug);
  await expect(page.getByRole("log", { name: "Conversation" })).toBeVisible();
}

async function send(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill(text);
  await box.press("Enter");
  await expect(page.getByRole("log").getByText(text, { exact: true })).toBeVisible();
}

test.use({ actionTimeout: 15_000 });

test("chat and polls: talk, notices, vote, leave, offer, offline and cancel", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(300_000);
  if (!baseURL) throw new Error("The real-stack config needs a base URL");
  const run = randomBytes(4).toString("hex");
  const title = "W4 chat loop " + run;
  const email = (actor: string) => `w3-${run}-${actor}@example.com`;
  const password = "W4! " + randomBytes(15).toString("hex");
  // Virtuoso draws only the rows in view, so a tall window keeps the whole history in it.
  const contexts = await Promise.all(
    ["host", "a", "b"].map(() =>
      browser.newContext({ baseURL, locale: "en-GB", viewport: { width: 1440, height: 1500 } }),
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
        await pickDay(host, day);
        await host.getByLabel("Starts").fill("20:00");
        await host.getByLabel("Ends").fill("22:00");
        await newPlace(host, {
          name: "W4 Fixture Court " + run,
          areaId: areaId,
          address: "18 Jalan W4 Fixture",
        });
        await host.getByLabel("Total spots").fill("2");
        await openPart(host, "Advanced settings");
        await host.getByLabel("Minimum to go ahead").fill("2");
        await host.getByLabel("Waitlist places").fill("2");
        await expect(host.getByRole("switch", { name: "I'm joining" })).toBeChecked();
        await host.getByRole("button", { name: "Publish", exact: true }).click();
        await host.getByRole("dialog").getByRole("button", { name: "Publish activity" }).click();
        await expect(host).toHaveURL(/\/a\/[A-Za-z0-9]{10}$/);
        return new URL(host.url()).pathname;
      });
    const slug = activityPath.slice(3);

    await test.step("2 A joins and B waits; the waitlist cannot open the chat", async () => {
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
      await b.goto("/chat/" + slug);
      await expect(b.getByRole("alert")).toHaveText("You can't open this chat any more.");
      await expect(b.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    });

    let messagesUrl = "";
    await test.step("3 Host and A talk; markup stays text and arrives live", async () => {
      await openRoom(host, slug);
      await openRoom(a, slug);
      // Both live connections are open before anything is sent, so A can only get the message
      // by the push, after the drain, as the step means to show.
      await Promise.all([socketOpen(host), socketOpen(a)]);
      const sent = host.waitForResponse(
        (response) => response.request().method() === "POST" && /\/messages$/.test(response.url()),
      );
      await send(host, "Hello <b>team</b>");
      const response = await sent;
      expect(response.status()).toBe(201);
      messagesUrl = response.url();
      // With no worker running the message is only in the outbox, so A has not got it yet.
      await expect(a.getByText("Hello <b>team</b>", { exact: true })).toHaveCount(0);
      await drain();
      await expect(a.getByRole("log").getByText("Hello <b>team</b>", { exact: true })).toBeVisible(
        LIVE,
      );
      await expect(a.getByRole("log").locator("b")).toHaveCount(0);
      await send(a, "See you at 8");
      await drain();
      await expect(host.getByRole("log").getByText("See you at 8", { exact: true })).toBeVisible(
        LIVE,
      );
    });

    await test.step("4 Host changes the time; the notice reaches A's list and room", async () => {
      await a.goto(activityPath);
      await host.goto(activityPath + "/manage");
      await host.getByLabel("Ends").fill("22:30");
      await host.getByRole("button", { name: "Save changes" }).click();
      await expect(host.getByText("Activity updated.")).toBeVisible();
      await drain();
      await expect(a.getByText("new messages").first()).toBeAttached();
      await a.getByRole("link", { name: /^Chat/ }).first().click();
      const list = a.getByRole("complementary", { name: "Messages" });
      const row = list.getByRole("link", { name: new RegExp(title) });
      await expect(row.getByLabel("1 unread")).toBeVisible();
      await expect(row.getByText(/The time changed to .*22:30/)).toBeVisible();
      await row.click();
      await expect(a.getByRole("log").getByText(/The time changed to .*22:30\./)).toBeVisible();
      await openRoom(host, slug);
      await expect(host.getByRole("log").getByText(/The time changed to .*22:30\./)).toBeVisible();
    });

    let pollId = "";
    let optionId = "";
    await test.step("5 Host starts a poll that ends before the activity; A votes, changes and withdraws", async () => {
      await host.getByRole("button", { name: "Start a poll" }).click();
      const dialog = host.getByRole("dialog", { name: "Start a poll" });
      await dialog.getByRole("textbox", { name: "Question" }).fill(QUESTION);
      await dialog.getByRole("textbox", { name: "Option 1" }).fill(FIRST);
      await dialog.getByRole("textbox", { name: "Option 2" }).fill(SECOND);
      await dialog.getByRole("button", { name: "Add an option" }).click();
      await dialog.getByRole("textbox", { name: "Option 3" }).fill(THIRD);
      await dialog.getByRole("radio", { name: "Before the activity starts" }).check();
      const created = host.waitForResponse(
        (response) => response.request().method() === "POST" && /\/polls$/.test(response.url()),
      );
      await dialog.getByRole("button", { name: "Start poll" }).click();
      const body = await (await created).json();
      pollId = body.id;
      optionId = body.poll.options[0].id;
      await expect(dialog).toHaveCount(0);
      await drain();
      const group = a.getByRole("radiogroup", { name: QUESTION });
      await expect(group).toBeVisible(LIVE);
      await expect(group.getByRole("radio")).toHaveCount(3);
      // Question and options are text: no element is made from the `<i>` typed in the option.
      await expect(a.getByRole("log").locator("i")).toHaveCount(0);
      await expect(host.getByRole("log").locator("i")).toHaveCount(0);
      await expect(a.getByText(/^Closes /)).toBeVisible();

      await option(a, FIRST, 0).check();
      await expect(a.getByText("Total votes: 1")).toBeVisible();
      await drain();
      await expect(host.getByText("Total votes: 1")).toBeVisible(LIVE);
      await expect(option(host, FIRST, 1)).toBeVisible();

      await option(a, SECOND, 0).check();
      await drain();
      await expect(option(host, SECOND, 1)).toBeVisible(LIVE);
      await expect(option(host, FIRST, 0)).toBeVisible();
      await expect(host.getByText("Total votes: 1")).toBeVisible();

      await a.getByRole("button", { name: "Withdraw my vote" }).click();
      await expect(a.getByText("Total votes: 0")).toBeVisible();
      await drain();
      await expect(host.getByText("Total votes: 0")).toBeVisible(LIVE);
    });

    await test.step("6 A and the host vote; both rooms show two votes", async () => {
      await option(a, FIRST, 0).check();
      await option(host, SECOND, 0).check();
      await drain();
      await expect(host.getByText("Total votes: 2")).toBeVisible(LIVE);
      await expect(a.getByText("Total votes: 2")).toBeVisible(LIVE);
      await expect(option(a, FIRST, 1)).toBeVisible();
      await expect(option(a, SECOND, 1)).toBeVisible();
    });

    await test.step("7 A leaves: the vote goes, B gets the seat and can vote", async () => {
      await a.goto(activityPath);
      await place(a).getByRole("button", { name: "Leave activity" }).click();
      await a
        .getByRole("dialog", { name: "Leave this activity?" })
        .getByRole("button", { name: "Leave activity" })
        .click();
      await expect(place(a).getByRole("button", { name: "Join waitlist" })).toBeVisible();
      await drain();
      await expect(host.getByText("Total votes: 1")).toBeVisible(LIVE);
      await expect(option(host, FIRST, 0)).toBeVisible();
      await expect(option(host, SECOND, 1)).toBeVisible();

      await b.goto(activityPath);
      await expect(place(b).getByText("A spot is yours to claim")).toBeVisible();
      // T-W5.02: the offer pop-up comes up over the page once it is idle; close it to use the bar.
      await place(b).getByRole("button", { name: "Accept spot" }).click();
      await expect(place(b).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await openRoom(b, slug);
      await expect(b.getByRole("textbox", { name: "Message" })).toBeVisible();
      await expect(b.getByText("Total votes: 1")).toBeVisible();
      await option(b, THIRD, 0).check();
      await drain();
      await expect(host.getByText("Total votes: 2")).toBeVisible(LIVE);
      await expect(option(host, THIRD, 1)).toBeVisible();
    });

    await test.step("8 B goes offline for 30 seconds and catches up on return", async () => {
      await contexts[2].setOffline(true);
      await send(host, "Dinner is at 10");
      await option(host, THIRD, 1).check();
      await drain();
      await expect(host.getByText("Total votes: 2")).toBeVisible();
      await expect(option(host, THIRD, 2)).toBeVisible();
      await b.waitForTimeout(30_000);
      // Offline means offline: nothing arrived while the connection was down.
      await expect(b.getByText("Dinner is at 10", { exact: true })).toHaveCount(0);
      await expect(option(b, THIRD, 1)).toBeVisible();
      await contexts[2].setOffline(false);
      await expect(b.getByText("Dinner is at 10", { exact: true })).toBeVisible({
        timeout: 20_000,
      });
      await expect(option(b, THIRD, 2)).toBeVisible({ timeout: 20_000 });
      await expect(b.getByText("Total votes: 2")).toBeVisible();
    });

    await test.step("9 Host cancels: notice, read-only room, frozen poll, refused sends", async () => {
      await host.goto(activityPath + "/manage");
      await host.getByRole("button", { name: "Cancel activity" }).click();
      const dialog = host.getByRole("dialog", { name: "Cancel activity" });
      await dialog.getByLabel("Reason").fill("Court flooded");
      await dialog.getByRole("button", { name: "Cancel for everyone" }).click();
      await expect(host.getByText("Activity cancelled.")).toBeVisible();
      await drain();
      const log = b.getByRole("log");
      await expect(log.getByText("This activity was cancelled.")).toBeVisible(LIVE);
      await b.reload();
      await expect(log.getByText("This activity was cancelled.")).toBeVisible();
      await expect(
        b.getByText("This activity is over or cancelled. Its history stays here."),
      ).toBeVisible();
      await expect(b.getByText("Reason: Court flooded")).toBeVisible();
      await expect(b.getByRole("textbox", { name: "Message" })).toHaveCount(0);
      await expect(b.getByRole("button", { name: "Start a poll" })).toHaveCount(0);
      // The poll keeps the result it had: nobody lost a vote, and nobody can change one.
      await expect(b.getByText("This poll is closed.")).toBeVisible();
      await expect(b.getByText("Total votes: 2")).toBeVisible();
      await expect(option(b, THIRD, 2)).toBeVisible();
      for (const radio of await b.getByRole("radio").all()) await expect(radio).toBeDisabled();
      await expect(b.getByRole("button", { name: "Withdraw my vote" })).toHaveCount(0);

      const csrf = (await contexts[2].cookies()).find(
        (cookie) => cookie.name === "__Host-gatherx-csrf",
      )?.value;
      expect(csrf).toBeTruthy();
      // The browser adds Origin to a request like this; the request context does not.
      const headers = { "X-GatherX-Client": "web", "X-CSRF-Token": csrf ?? "", Origin: baseURL };
      const late = await b.request.post(messagesUrl, {
        headers,
        data: { client_message_id: randomUUID(), body: "too late" },
      });
      expect(late.status(), await late.text()).toBe(409);
      expect((await late.json()).error.code).toBe("CHAT_READ_ONLY");
      const vote = await b.request.put(
        `${messagesUrl.replace(/messages$/, "")}polls/${pollId}/vote`,
        {
          headers,
          data: { option_id: optionId },
        },
      );
      expect(vote.status(), await vote.text()).toBe(409);
      expect((await vote.json()).error.code).toBe("CHAT_READ_ONLY");
    });

    await test.step("10 Reading again shows the same state, in the list too", async () => {
      await b.goto("/chat");
      const row = b
        .getByRole("complementary", { name: "Messages" })
        .getByRole("link", { name: new RegExp(title) });
      await expect(row.getByText("This activity was cancelled.")).toBeVisible();
      await row.click();
      await expect(b.getByText("Total votes: 2")).toBeVisible();
      await expect(b.getByText("This poll is closed.")).toBeVisible();
      await expect(b.getByRole("log").getByText("Dinner is at 10", { exact: true })).toBeVisible();
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
