import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "../app/providers";
import { privateKey, sessionKeys } from "../features/auth/session-cache";
import type { Profile } from "../lib/api";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { SettingsRoute } from "./SettingsRoute";

const CSRF = "test-csrf-token";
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
const LATER = "2099-01-24T06:10:00Z";

const failure = (code: string, status: number) =>
  HttpResponse.json({ error: { code, message: "x" } }, { status });

/** Answers one write and records its body; without the CSRF header it answers 403. */
function answer(method: "put" | "post", path: string, reply: (body: unknown) => Response) {
  const bodies: unknown[] = [];
  server.use(
    http[method](`*/api/v1/${path}`, async ({ request }) => {
      if (request.headers.get("X-CSRF-Token") !== CSRF)
        return new HttpResponse(null, { status: 403 });
      const body = await request.json();
      bodies.push(body);
      return reply(body);
    }),
  );
  return bodies;
}

function open(path: string, session: Profile = ada) {
  const router = createMemoryRouter(
    [{ path: "/settings/:section?/:item?", element: <SettingsRoute /> }],
    { initialEntries: [path] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, session);
  renderWithProviders(<RouterProvider router={router} />, client);
  return { client, router, user: userEvent.setup() };
}

beforeEach(() => {
  document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
});
afterEach(() => {
  document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  localStorage.clear();
  initI18n("en");
});

describe("Settings › Account", () => {
  it("is two rows, each with a line that says what it opens, and no way to delete the account", () => {
    open("/settings/account");
    const section = screen.getByRole("region", { name: "Account" });
    const rows = within(section).getAllByRole("link");
    expect(rows.map((row) => [row.textContent, row.getAttribute("href")])).toEqual([
      ["Account information Your email and username.", "/settings/account/information"],
      ["Change your password Signs out your other devices.", "/settings/account/password"],
    ]);
    expect(screen.queryByText(/delete/i)).not.toBeInTheDocument();
  });

  it("opens a row at its heading and leads back to the rows", async () => {
    const { router, user } = open("/settings/account");
    await user.click(screen.getByRole("link", { name: /^Change your password/ }));
    expect(router.state.location.pathname).toBe("/settings/account/password");
    const heading = screen.getByRole("heading", { level: 2, name: "Change your password" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("link", { name: "All settings" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Back to Account" }));
    expect(router.state.location.pathname).toBe("/settings/account");
    expect(screen.getByRole("link", { name: /^Account information/ })).toBeVisible();
  });

  it("sends an unknown page back to its section", async () => {
    const { router } = open("/settings/account/delete");
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/account"));
    await router.navigate("/settings/language/password");
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/language"));
  });

  it.each([
    ["zh-CN", "账号信息", "更改密码", "用户名每 30 天只能改一次", "这个设备不会"],
    ["ms", "Maklumat akaun", "Tukar kata laluan anda", "sekali setiap 30 hari", "kekal log masuk"],
  ] as const)("has its texts in %s", async (locale, info, password, rule, intro) => {
    initI18n(locale);
    const { router } = open("/settings/account/information");
    expect(await screen.findByRole("heading", { level: 2, name: info })).toBeVisible();
    expect(screen.getByText(new RegExp(rule))).toBeVisible();
    await router.navigate("/settings/account/password");
    expect(await screen.findByRole("heading", { level: 2, name: password })).toBeVisible();
    expect(screen.getByText(new RegExp(intro))).toBeVisible();
  });
});

describe("Account information", () => {
  it("shows the email as text only, and the two rules beside the username", () => {
    open("/settings/account/information");
    expect(screen.getByText("ada@example.com")).toBeVisible();
    expect(screen.getByText("Verified")).toBeVisible();
    expect(screen.getByText("@ada")).toBeVisible();
    expect(screen.getAllByRole("textbox")).toEqual([screen.getByLabelText("New username")]);
    expect(
      screen.getByText(/once every 30 days\. For 90 days .* your old username leads to/),
    ).toBeVisible();
  });

  it("changes the username, gives the new one to the whole app and says when the next change is", async () => {
    const bodies = answer("put", "users/me/username", () =>
      HttpResponse.json({ ...ada, username: "ada_new", username_changeable_at: LATER }),
    );
    const { client, user } = open("/settings/account/information");
    const other = privateKey(ada.id, "activities");
    client.setQueryData(other, "an activity hosted by @ada");
    await user.type(screen.getByLabelText("New username"), " Ada_New ");
    await user.click(screen.getByRole("button", { name: "Change username" }));

    const message = await screen.findByText("Your username is now @ada_new.");
    expect(bodies).toEqual([{ username: "ada_new" }]);
    // The form is gone, so the focus is on the message in its place.
    await waitFor(() => expect(message).toHaveFocus());
    expect(screen.queryByLabelText("New username")).not.toBeInTheDocument();
    expect(screen.getByText("You can change it again from 24 Jan 2099, 14:10.")).toBeVisible();
    // The sidebar and every link to the own profile read this one profile.
    expect(client.getQueryData<Profile>(sessionKeys.session)?.username).toBe("ada_new");
    expect(client.getQueryState(other)?.isInvalidated).toBe(true);
  });

  it("offers no form while the 30 days last", () => {
    open("/settings/account/information", { ...ada, username_changeable_at: LATER });
    expect(screen.getByText("You can change it again from 24 Jan 2099, 14:10.")).toBeVisible();
    expect(screen.queryByLabelText("New username")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change username" })).not.toBeInTheDocument();
  });

  it("checks the username before it is sent", async () => {
    const bodies = answer("put", "users/me/username", () => HttpResponse.json(ada));
    const { user } = open("/settings/account/information");
    const field = screen.getByLabelText("New username");
    await user.type(field, "a-b{Enter}");
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveAccessibleDescription(/Use 3 to 20 lowercase letters/);
    expect(bodies).toEqual([]);
  });

  it("says on the field that a username is taken, and keeps what was typed", async () => {
    answer("put", "users/me/username", () => failure("USERNAME_TAKEN", 409));
    const { client, user } = open("/settings/account/information");
    const field = screen.getByLabelText("New username");
    await user.type(field, "grace{Enter}");
    await waitFor(() =>
      expect(field).toHaveAccessibleDescription(/This username is not available\. Try another\./),
    );
    expect(field).toHaveFocus();
    expect(field).toHaveValue("grace");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(client.getQueryData<Profile>(sessionKeys.session)?.username).toBe("ada");
  });

  it("says that a change is too soon, and then when it is possible", async () => {
    answer("put", "users/me/username", () => failure("USERNAME_CHANGE_TOO_SOON", 409));
    server.use(
      http.get("*/api/v1/users/me", () =>
        HttpResponse.json({ ...ada, username: "ada_two", username_changeable_at: LATER }),
      ),
    );
    const { user } = open("/settings/account/information");
    await user.type(screen.getByLabelText("New username"), "grace{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You changed your username less than 30 days ago, so you cannot change it yet.",
    );
    expect(await screen.findByText(/You can change it again from 24 Jan 2099/)).toBeVisible();
    expect(screen.getByText("@ada_two")).toBeVisible();
  });

  it("says that it did not work when the server fails, and lets the person try again", async () => {
    answer("put", "users/me/username", () => failure("INTERNAL", 503));
    const { user } = open("/settings/account/information");
    await user.type(screen.getByLabelText("New username"), "grace{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not change your username. Try again.",
    );
    expect(screen.getByRole("button", { name: "Change username" })).toBeEnabled();
  });
});

describe("Change your password", () => {
  async function fill(
    user: ReturnType<typeof userEvent.setup>,
    current: string,
    next: string,
    again = next,
  ) {
    if (current) await user.type(screen.getByLabelText("Current password"), current);
    if (next) await user.type(screen.getByLabelText("New password"), next);
    if (again) await user.type(screen.getByLabelText("Confirm new password"), again);
    await user.click(screen.getByRole("button", { name: "Change password" }));
  }

  it("sends both passwords, clears the fields and says who stays signed in", async () => {
    const bodies = answer(
      "post",
      "auth/change-password",
      () => new HttpResponse(null, { status: 204 }),
    );
    const { client, user } = open("/settings/account/password");
    expect(
      screen.getByText("Your other devices are signed out at once. This device stays signed in."),
    ).toBeVisible();
    const current = screen.getByLabelText("Current password");
    const next = screen.getByLabelText("New password");
    expect(current).toHaveAttribute("autocomplete", "current-password");
    expect(next).toHaveAttribute("autocomplete", "new-password");
    await fill(user, "old password 1", "a new password");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Password changed. Your other devices are signed out, and this one stays signed in.",
    );
    expect(bodies).toEqual([
      { current_password: "old password 1", new_password: "a new password" },
    ]);
    for (const field of [current, next, screen.getByLabelText("Confirm new password")])
      expect(field).toHaveValue("");
    expect(client.getQueryData<Profile>(sessionKeys.session)?.id).toBe(ada.id);
  });

  it("checks the three fields before anything is sent", async () => {
    const bodies = answer(
      "post",
      "auth/change-password",
      () => new HttpResponse(null, { status: 204 }),
    );
    const { user } = open("/settings/account/password");
    await fill(user, "", "short", "other");
    const current = screen.getByLabelText("Current password");
    await waitFor(() => expect(current).toHaveFocus());
    expect(current).toHaveAccessibleDescription("Fill in this field.");
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "Use at least 12 characters. This password is too short.",
    );
    await user.type(current, "old password 1");
    await user.type(screen.getByLabelText("New password"), " but longer");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Confirm new password")).toHaveAccessibleDescription(
        "The passwords do not match.",
      ),
    );
    expect(bodies).toEqual([]);
  });

  it("says on the field that the current password is wrong, and clears that when it is typed again", async () => {
    answer("post", "auth/change-password", () => failure("WRONG_PASSWORD", 422));
    const { user } = open("/settings/account/password");
    await fill(user, "not my password", "a new password");
    const current = screen.getByLabelText("Current password");
    await waitFor(() =>
      expect(current).toHaveAccessibleDescription("This is not your current password."),
    );
    expect(current).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toHaveValue("a new password");
    await user.type(current, "x");
    await waitFor(() => expect(current).not.toHaveAccessibleDescription());
  });

  it.each([
    [429, "RATE_LIMITED", "Too many attempts. Wait 15 minutes and try again."],
    [422, "VALIDATION_ERROR", "Could not change your password. Try again."],
    [503, "INTERNAL", "Could not change your password. Try again."],
  ])("explains a %i answer", async (status, code, text) => {
    answer("post", "auth/change-password", () => failure(code, status));
    const { user } = open("/settings/account/password");
    await fill(user, "old password 1", "a new password");
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
