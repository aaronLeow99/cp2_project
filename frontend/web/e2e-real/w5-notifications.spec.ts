import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";

// The W5 browser check for the notification center: three people, one two-seat activity, the real
// API, PostgreSQL and Redis. No worker runs, so what goes through the outbox (the RSVP consumer
// that writes the notification, then `notification.created`) is followed by the `drain-outbox`
// fixture, and the 1 second is counted from the end of the drain, as in W4.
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
      await expect(place(a).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await b.goto(activityPath);
      await signIn(b, email("b"), password);
      await place(b).getByRole("button", { name: "Join waitlist" }).click();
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
