import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RequireAuth } from "../app/guards";
import { createQueryClient } from "../app/providers";
import { AuthPage } from "../features/auth/components/AuthPage";
import { privateKey, sessionKeys } from "../features/auth/session-cache";
import { DRAFT_PREFIX } from "../features/create/draft-keys";
import { currentInvite, stashInvite } from "../features/invites/storage";
import { readClosedOffers, writeClosedOffers } from "../features/notifications/closed-offers";
import type { Profile } from "../lib/api";
import { DISPLAY_KEY } from "../lib/display";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { SettingsRoute } from "./SettingsRoute";

/** Settings › Account › Delete account (ADR 0028), with the guard and the real sign-in page. */

const CSRF = "test-csrf-token";
const PATH = "/settings/account/delete";
const ada: Profile = {
  id: "fixture-viewer",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  username_changeable_at: null,
  display_name: "Ada",
  bio: null,
  home_area_id: null,
  interests: [],
  home_point: null,
  consents: [],
};
const DELETED = "Your account is deleted. You are signed out on every device.";
const FAILED = "Could not delete your account. Try again.";

const failure = (code: string, status: number, more: object = {}) =>
  HttpResponse.json({ error: { code, message: "x" }, ...more }, { status });

/** Answers the deletion and records its body; without the CSRF header it answers 403. */
function answer(reply: () => Response | Promise<Response>) {
  const bodies: unknown[] = [];
  server.use(
    http.delete("*/api/v1/users/me", async ({ request }) => {
      if (request.headers.get("X-CSRF-Token") !== CSRF)
        return new HttpResponse(null, { status: 403 });
      bodies.push(await request.json());
      return reply();
    }),
  );
  return bodies;
}
const gone = () => new HttpResponse(null, { status: 204 });

/** What the session check finds afterwards. */
const session = (profile: Profile | null) =>
  server.use(
    http.get("*/api/v1/users/me", () =>
      profile ? HttpResponse.json(profile) : failure("AUTH_REQUIRED", 401),
    ),
  );

function open(path = PATH) {
  const router = createMemoryRouter(
    [
      {
        element: <RequireAuth />,
        children: [
          { path: "/settings/:section?/:item?", element: <SettingsRoute /> },
          { path: "/a/:slug/manage", element: <h1>Manage page</h1> },
        ],
      },
      { path: "/login", element: <AuthPage /> },
    ],
    { initialEntries: [path] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, ada);
  renderWithProviders(<RouterProvider router={router} />, client);
  return { client, router, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

const field = () => screen.getByLabelText("Current password");
const button = () => screen.getByRole("button", { name: "Delete account" });
const question = () => screen.findByRole("dialog", { name: "Delete your account for good?" });

async function ask(user: User, password = "my password") {
  await user.type(field(), password);
  await user.click(button());
  return within(await question());
}
async function remove(user: User) {
  await user.click((await ask(user)).getByRole("button", { name: "Delete for good" }));
}

beforeEach(() => {
  document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
});
afterEach(() => {
  document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  localStorage.clear();
  sessionStorage.clear();
  initI18n("en");
});

describe("Delete account", () => {
  it("says first what is deleted and what stays, and that there is no way back", async () => {
    const { user } = open("/settings/account");
    await user.click(screen.getByRole("link", { name: /^Delete account/ }));
    const heading = screen.getByRole("heading", { level: 2, name: "Delete account" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(
      screen.getByText("Your account is deleted at once, and it cannot be restored."),
    ).toBeVisible();
    const items = (name: string) =>
      within(screen.getByRole("list", { name }))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    const goes = items("What is deleted");
    expect(goes).toHaveLength(6);
    expect(goes[0]).toMatch(/^Your name, username, email, password/);
    expect(goes).toContain("Your private gear lists and your recommendation records");
    expect(items("What stays")).toEqual([
      "Your chat messages, and your votes in polls that have ended, until the chat is removed",
      "Activities you hosted or joined that have started, ended or been cancelled, with their title and description",
      "Attendance records",
    ]);
    expect(screen.getByText("Others see “Deleted user” instead of your name.")).toBeVisible();
    expect(screen.getByText(/Nobody else can ever take your username\./)).toBeVisible();
    // The explanation comes before the field, for a reader of the page as well.
    expect(
      screen.getByText("Attendance records").compareDocumentPosition(field()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(field()).toHaveAttribute("autocomplete", "current-password");
  });

  it.each([
    ["zh-CN", "删除账号", "会删掉的", "会留下的", /推荐记录/, /“已注销用户”/],
    [
      "ms",
      "Padam akaun",
      "Apa yang dipadam",
      "Apa yang kekal",
      /rekod cadangan/,
      /“Pengguna dipadam”/,
    ],
  ] as const)("has its texts in %s", (locale, title, goes, stays, lists, name) => {
    initI18n(locale);
    open();
    expect(screen.getByRole("heading", { level: 2, name: title })).toBeVisible();
    expect(within(screen.getByRole("list", { name: goes })).getByText(lists)).toBeVisible();
    expect(screen.getByRole("list", { name: stays })).toBeVisible();
    expect(screen.getByText(name)).toBeVisible();
    expect(screen.getByRole("button", { name: title })).toBeVisible();
  });

  it("asks for the password before it asks anything else", async () => {
    const bodies = answer(gone);
    const { user } = open();
    await user.click(button());
    await waitFor(() => expect(field()).toHaveFocus());
    expect(field()).toHaveAccessibleDescription("Fill in this field.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bodies).toEqual([]);
  });

  it("asks once more, and keeping the account sends nothing", async () => {
    const bodies = answer(gone);
    const { user } = open();
    const dialog = await ask(user);
    expect(
      dialog.getByText("You are signed out on every device, and the account cannot be restored."),
    ).toBeVisible();
    // The safe answer is first, so Enter on the open question deletes nothing.
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Keep my account" })).toHaveFocus(),
    );
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(button()).toHaveFocus();
    expect(field()).toHaveValue("my password");
    expect(bodies).toEqual([]);
  });

  it("deletes the account, forgets it on this device and says so on the sign-in page", async () => {
    const bodies = answer(gone);
    const { client, router, user } = open();
    const own = privateKey(ada.id, "chats");
    client.setQueryData(own, "a chat");
    localStorage.setItem(`${DRAFT_PREFIX}${ada.id}`, "a draft");
    localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark", locale: "en" }));
    document.documentElement.classList.add("dark");
    stashInvite("Ab3dE5gH7j", "token");
    writeClosedOffers(new Set(["offer-1"]));

    await remove(user);
    const notice = await screen.findByText(DELETED);
    expect(bodies).toEqual([{ password: "my password" }]);
    await waitFor(() => expect(notice).toHaveFocus());
    expect(notice).toHaveAttribute("role", "status");
    expect(screen.getByRole("heading", { level: 1, name: "Sign in to GatherX" })).toBeVisible();
    // Nothing to come back to: the next person who signs in here starts at the front page.
    expect(router.state.location.pathname + router.state.location.search).toBe("/login");

    expect(client.getQueryData(sessionKeys.session)).toBeNull();
    expect(client.getQueryData(own)).toBeUndefined();
    expect(localStorage.getItem(`${DRAFT_PREFIX}${ada.id}`)).toBeNull();
    expect(localStorage.getItem(DISPLAY_KEY)).toBeNull();
    expect(document.documentElement).not.toHaveClass("dark");
    expect(currentInvite("Ab3dE5gH7j", undefined)).toBeUndefined();
    expect(readClosedOffers().size).toBe(0);
    // The other tabs of this browser hear that the login is gone.
    expect(localStorage.getItem("gatherx.session-change")).toMatch(/^out:/);
  });

  it("cannot be closed or pressed again while the answer is on its way", async () => {
    let release = () => {};
    const wait = new Promise<void>((resolve) => (release = resolve));
    const bodies = answer(async () => {
      await wait;
      return gone();
    });
    const { user } = open();
    await remove(user);
    await waitFor(() => expect(bodies).toHaveLength(1));
    await user.keyboard("{Escape}");
    const dialog = within(await question());
    expect(dialog.getByRole("button", { name: "Keep my account" })).toBeDisabled();
    await user.click(dialog.getByRole("button", { name: /Delete for good/ }));
    release();
    expect(await screen.findByText(DELETED)).toBeVisible();
    expect(bodies).toHaveLength(1);
  });

  it("says on the field that the password is wrong", async () => {
    answer(() => failure("WRONG_PASSWORD", 422));
    const { client, user } = open();
    await remove(user);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(field()).toHaveAccessibleDescription("This is not your current password.");
    await waitFor(() => expect(field()).toHaveFocus());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(client.getQueryData<Profile>(sessionKeys.session)?.id).toBe(ada.id);
    await user.type(field(), "x");
    await waitFor(() => expect(field()).not.toHaveAccessibleDescription());
  });

  it("asks the person to wait after too many attempts", async () => {
    answer(() => failure("RATE_LIMITED", 429));
    const { user } = open();
    await remove(user);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Too many attempts. Wait 15 minutes and try again.");
    await waitFor(() => expect(alert).toHaveFocus());
    expect(field()).not.toHaveAccessibleDescription();
  });

  it("lists the activities that have not ended, each with a way to its manage page", async () => {
    answer(() =>
      failure("HOSTING_NOT_ENDED", 409, {
        activities: [
          {
            id: "a1",
            public_slug: "Futsal0001",
            title: "Friday futsal",
            starts_at: "2099-12-19T12:00:00Z",
            ends_at: "2099-12-19T14:00:00Z",
          },
          {
            id: "a2",
            public_slug: "Hike000002",
            title: "Sunrise hike",
            starts_at: "2099-12-26T22:00:00Z",
            ends_at: "2099-12-27T02:00:00Z",
          },
        ],
      }),
    );
    const { client, router, user } = open();
    await remove(user);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "You host activities that have not ended.Open each one to cancel it, or wait until it ends.",
    );
    await waitFor(() => expect(alert).toHaveFocus());
    const futsal = screen.getByRole("link", { name: /^Friday futsal.*19 Dec 2099/ });
    expect(futsal).toHaveAttribute("href", "/a/Futsal0001/manage");
    expect(screen.getByRole("link", { name: /^Sunrise hike/ })).toHaveAttribute(
      "href",
      "/a/Hike000002/manage",
    );
    expect(client.getQueryData<Profile>(sessionKeys.session)?.id).toBe(ada.id);
    await user.click(futsal);
    expect(router.state.location.pathname).toBe("/a/Futsal0001/manage");
  });

  it.each([
    ["a server error", () => failure("INTERNAL", 503)],
    ["a refused body", () => failure("VALIDATION_ERROR", 422)],
    ["no answer", () => HttpResponse.error()],
  ])("after %s it is still signed in: says that nothing was deleted", async (_name, reply) => {
    answer(reply);
    session(ada);
    const { client, router, user } = open();
    await remove(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);
    expect(router.state.location.pathname).toBe(PATH);
    expect(client.getQueryData<Profile>(sessionKeys.session)?.id).toBe(ada.id);
    expect(button()).toBeEnabled();
  });

  it.each([
    ["no answer", () => HttpResponse.error()],
    ["an expired login", () => failure("AUTH_REQUIRED", 401)],
  ])("after %s and no login left: the sign-in page, without a claim", async (_name, reply) => {
    answer(reply);
    session(null);
    const { client, router, user } = open();
    await remove(user);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in to GatherX" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe(`?next=${encodeURIComponent(PATH)}`);
    expect(screen.queryByText(DELETED)).not.toBeInTheDocument();
    expect(client.getQueryData(sessionKeys.session)).toBeNull();
  });

  it("stays when the session check fails too", async () => {
    answer(() => HttpResponse.error());
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.error()));
    const { router, user } = open();
    await remove(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);
    expect(router.state.location.pathname).toBe(PATH);
  });
});
