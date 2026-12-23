import { expect, test, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";

/** The Sports category asks a level (PR 6): choose one in the dialog and confirm. */
async function chooseLevel(page: Page, confirm: string, level = "Beginner") {
  const dialog = page.getByRole("dialog", { name: "Your level" });
  await dialog.getByRole("radio", { name: level }).check();
  await dialog.getByRole("button", { name: confirm }).click();
}

const root = resolve(import.meta.dirname, "../../..");
const runCommand = promisify(execFile);
const address = "18 Jalan W3 Fixture";
const paymentNote = "W3 fixture: pay at the court";
const guestName = "W3 Share Guest";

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
    { cwd: root, env, timeout: 30_000 },
  );
  return stdout.trim();
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email or username").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

function place(page: Page) {
  return page.getByRole("region", { name: "Your place" });
}

async function expectPrivateFieldsHidden(page: Page) {
  await expect(page.getByText(address, { exact: true })).toHaveCount(0);
  await expect(page.getByText(paymentNote, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Open in Maps/ })).toHaveCount(0);
}

function activityPlaces(page: Page, places: string) {
  return page
    .getByRole("region", { name: "Activity at a glance" })
    .getByText(places, { exact: true });
}

test("paid activity: publish, waitlist and promote, share and book, verify attendance", async ({
  browser,
  baseURL,
  request,
}) => {
  if (!baseURL) throw new Error("The real-stack config needs a base URL");
  const run = randomBytes(4).toString("hex");
  const title = "W3 core loop " + run;
  const email = (actor: string) => `w3-${run}-${actor}@example.com`;
  const password = "W3! " + randomBytes(15).toString("hex");
  const mailpit = new URL(process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025");
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(mailpit.hostname);
  const contexts = await Promise.all(
    ["host", "a", "b", "guest"].map(() => browser.newContext({ baseURL, locale: "en-GB" })),
  );
  try {
    const [host, a, b, guest] = await Promise.all(contexts.map((context) => context.newPage()));
    const { categoryId, areaId } =
      await test.step("Seed three verified accounts on the test database", async () => {
        const mailSettings = await request.get(new URL("/api/v1/webui", mailpit).href);
        expect(mailSettings.ok()).toBe(true);
        expect((await mailSettings.json()).MessageRelay.Enabled).toBe(false);
        return JSON.parse(
          await fixture(["seed", run], { ...process.env, GATHERX_W3_TEST_PASSWORD: password }),
        ) as {
          categoryId: string;
          areaId: string;
        };
      });

    const activityPath =
      await test.step("Host publishes a paid two-seat activity and occupies one spot", async () => {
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
        await host.getByLabel("Venue name").fill("W3 Fixture Court " + run);
        await host.getByLabel("Address", { exact: true }).fill(address);
        await host.getByLabel("Total spots").fill("2");
        await host.getByLabel("Minimum to go ahead").fill("2");
        await host.getByLabel("Waitlist places").fill("2");
        await host.getByRole("radio", { name: "Paid", exact: true }).check();
        await host.getByLabel("Fee per person (RM)").fill("15");
        await host.getByLabel("Payment note", { exact: true }).fill(paymentNote);
        const gear = host.getByRole("region", { name: "Gear checklist" });
        await gear.getByLabel("Item name").fill("Indoor shoes");
        await gear.getByRole("button", { name: "Add item" }).click();
        await gear.getByLabel("Item name").fill("Spare net");
        await gear.getByLabel("Item type").selectOption("shared");
        await gear.getByRole("button", { name: "Add item" }).click();
        await expect(gear.getByText("Spare net")).toBeVisible();
        await expect(host.getByRole("checkbox", { name: /I will play/ })).toBeChecked();
        await host.getByRole("button", { name: "Review activity" }).click();
        await host.getByRole("dialog").getByRole("button", { name: "Publish activity" }).click();
        await expect(host).toHaveURL(/\/a\/[A-Za-z0-9]{10}$/);
        await expect(host.getByRole("heading", { name: title })).toBeVisible();
        await expect(activityPlaces(host, "1/2")).toBeVisible();
        await expect(host.getByText(paymentNote, { exact: true })).toBeVisible();
        return new URL(host.url()).pathname;
      });

    await test.step("A takes the last place and can see the address after joining", async () => {
      await a.goto(activityPath);
      await signIn(a, email("a"), password);
      await expect(place(a).getByRole("button", { name: "Join activity" })).toBeVisible();
      await expectPrivateFieldsHidden(a);
      await place(a).getByRole("button", { name: "Join activity" }).click();
      await chooseLevel(a, "Join activity");
      await expect(activityPlaces(a, "2/2")).toBeVisible();
      await expect(place(a).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await expect(a.getByText(address, { exact: true })).toBeVisible();
      await expect(a.getByText(paymentNote, { exact: true })).toBeVisible();
    });

    await test.step("A checks personal gear and claims the shared net", async () => {
      const gear = a.getByRole("region", { name: "Gear checklist" });
      await gear.getByRole("checkbox", { name: "Check Indoor shoes", exact: true }).click();
      await expect(gear.getByRole("checkbox", { name: "Uncheck Indoor shoes" })).toBeChecked();
      await gear.getByRole("button", { name: "Claim", exact: true }).click();
      await expect(gear.getByText("Claimed by W3 Player A")).toBeVisible();
    });

    await test.step("B sees a full activity, joins the waitlist and gets position one", async () => {
      await b.goto(activityPath);
      await signIn(b, email("b"), password);
      await expect(activityPlaces(b, "2/2")).toBeVisible();
      await expect(place(b).getByRole("button", { name: "Join activity" })).toHaveCount(0);
      await place(b).getByRole("button", { name: "Join waitlist" }).click();
      await chooseLevel(b, "Join waitlist");
      await expect(place(b).getByText(/You're on the waitlist . #1/)).toBeVisible();
      await expectPrivateFieldsHidden(b);
      await expect(b.getByRole("region", { name: "Gear checklist" })).toHaveCount(0);
    });

    await test.step("A withdraws and B receives the offered seat", async () => {
      await place(a).getByRole("button", { name: "Leave activity" }).click();
      const leave = a.getByRole("dialog", { name: "Leave this activity?" });
      await leave.getByRole("button", { name: "Leave activity" }).click();
      await expect(place(a).getByRole("button", { name: "Join waitlist" })).toBeVisible();
      await expectPrivateFieldsHidden(a);
      await expect(a.getByRole("region", { name: "Gear checklist" })).toHaveCount(0);
      await b.reload();
      await expect(place(b).getByText("A spot is yours to claim")).toBeVisible();
      await expect(b.getByText(address, { exact: true })).toBeVisible();
      await expect(b.getByText(paymentNote, { exact: true })).toHaveCount(0);
    });

    await test.step("B accepts the offer and the activity is full again", async () => {
      // T-W5.02: the offer pop-up comes up over the page once it is idle; close it to use the bar.
      await place(b).getByRole("button", { name: "Accept spot" }).click();
      await expect(place(b).getByRole("button", { name: "Leave activity" })).toBeVisible();
      await expect(activityPlaces(b, "2/2")).toBeVisible();
      await expect(b.getByText(paymentNote, { exact: true })).toBeVisible();
    });

    await test.step("B reclaims the net before the RSVP cleanup worker runs", async () => {
      const gear = b.getByRole("region", { name: "Gear checklist" });
      await expect(gear.getByRole("checkbox", { name: "Check Indoor shoes" })).not.toBeChecked();
      await gear.getByRole("button", { name: "Claim", exact: true }).click();
      await expect(gear.getByText("Claimed by W3 Player B")).toBeVisible();
    });

    const shareUrl =
      await test.step("Host increases capacity to three and copies the share path", async () => {
        await host.reload();
        await host.getByRole("link", { name: "Manage", exact: true }).click();
        await host.getByLabel("Total spots").fill("3");
        await host.getByRole("button", { name: "Save changes" }).click();
        await expect(host.getByText("Activity updated.")).toBeVisible();
        await host.getByRole("link", { name: "View activity" }).click();
        await expect(activityPlaces(host, "2/3")).toBeVisible();
        await host.getByRole("button", { name: "Share", exact: true }).click();
        const url = await host.getByRole("dialog").getByLabel("Activity link").inputValue();
        expect(new URL(url).pathname).toBe("/share/activity/" + activityPath.slice(3));
        return url;
      });

    await test.step("Signed-out share recipient sees the limited preview and registers", async () => {
      await guest.goto(shareUrl);
      await expect(guest.getByRole("heading", { name: title })).toBeVisible();
      await expect(guest.getByText("2 / 3 going")).toBeVisible();
      await expectPrivateFieldsHidden(guest);
      await expect(guest.getByText("Spare net")).toHaveCount(0);
      await guest.getByRole("link", { name: "Create an account" }).click();
      await expect(guest.getByRole("heading", { name: "Create your account" })).toBeVisible();
      await guest.getByLabel("Display name").fill(guestName);
      await guest.getByLabel("Email address").fill(email("guest"));
      await guest.getByLabel("Password", { exact: true }).fill(password);
      await guest.getByRole("button", { name: "Create account", exact: true }).click();
      await expect(guest.getByText(/Registration submitted/)).toBeVisible();
    });

    await test.step("Guest verifies the Mailpit link, signs in, and onboards back to the same activity", async () => {
      await fixture(["drain-email"]);
      const search = new URL("/api/v1/search", mailpit);
      search.searchParams.set(
        "query",
        `to:"${email("guest")}" subject:"Verify your GatherX email"`,
      );
      const result = await request.get(search.href);
      expect(result.ok()).toBe(true);
      const { messages } = (await result.json()) as { messages: { ID: string }[] };
      expect(messages).toHaveLength(1);
      const message = await request.get(new URL("/api/v1/message/" + messages[0].ID, mailpit).href);
      expect(message.ok()).toBe(true);
      const emailText = (await message.json()).Text as string;
      const verificationUrl = emailText.match(
        /http:\/\/localhost:5173\/verify-email#token=[A-Za-z0-9_-]+/,
      )?.[0];
      if (!verificationUrl)
        throw new Error("Mailpit did not receive a localhost verification link");
      const verification = await contexts[3].newPage();
      await verification.goto(verificationUrl);
      await verification.getByRole("button", { name: "Verify email", exact: true }).click();
      await expect(verification.getByText("Email verified.")).toBeVisible();
      await verification.close();

      await signIn(guest, email("guest"), password);
      await expect(guest).toHaveURL(/\/onboarding\?next=/);
      await guest.getByRole("textbox", { name: "Username", exact: true }).fill(`w3_${run}_guest`);
      await guest.getByLabel("State", { exact: true }).selectOption("Selangor");
      await guest.getByLabel("Area", { exact: true }).selectOption("Petaling Jaya");
      await guest.getByRole("checkbox", { name: "Sports" }).check();
      await guest.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(guest).toHaveURL(baseURL + activityPath + "?from=share");
    });

    await test.step("Guest books the third place with share attribution", async () => {
      const booked = guest.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          /\/activities\/[^/]+\/rsvps$/.test(response.url()),
      );
      await place(guest).getByRole("button", { name: "Join activity" }).click();
      await chooseLevel(guest, "Join activity");
      const response = await booked;
      expect(response.status()).toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({
        source: "share_link",
        impression_id: null,
      });
      expect(await response.json()).toMatchObject({ status: "confirmed" });
      await expect(activityPlaces(guest, "3/3")).toBeVisible();
      await expect(guest.getByText(address, { exact: true })).toBeVisible();
    });

    await test.step("Host verifies attendance, with the host excluded and B locked as checked in", async () => {
      await fixture(["finish", activityPath.slice(3), email("b")]);
      await host.goto(activityPath + "/manage");
      await host.getByRole("tab", { name: "Attendance", exact: true }).click();
      const panel = host.getByRole("tabpanel", { name: "Attendance" });
      const checkedIn = panel.getByRole("listitem").filter({ hasText: "W3 Player B" });
      await expect(checkedIn.getByText(/Present .* checked in/)).toBeVisible();
      await expect(checkedIn.getByRole("button")).toHaveCount(0);
      await expect(panel.getByText("W3 Host", { exact: true })).toHaveCount(0);
      await expect(panel.getByText("W3 Player A", { exact: true })).toHaveCount(0);
      const guestRow = panel.getByRole("listitem").filter({ hasText: guestName });
      await expect(guestRow.getByText("Pending", { exact: true })).toBeVisible();
      const present = guestRow.getByRole("button", { name: "Present: " + guestName });
      const absent = guestRow.getByRole("button", { name: "Absent: " + guestName });
      await present.click();
      await expect(present).toBeDisabled();
      await absent.click();
      const correction = host.getByRole("dialog", { name: "Correct attendance for " + guestName });
      await correction.getByLabel("Reason").fill("Compared against the fixture sign-in sheet.");
      await correction.getByRole("button", { name: "Save changes" }).click();
      await expect(absent).toBeDisabled();
      await host.reload();
      await host.getByRole("tab", { name: "Attendance", exact: true }).click();
      await expect(absent).toBeDisabled();
      await expect(checkedIn.getByRole("button")).toHaveCount(0);
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
