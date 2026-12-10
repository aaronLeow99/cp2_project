import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthPage } from "./AuthPage";
import { initI18n } from "../../../lib/i18n";
import { server } from "../../../test/server";

const CSRF = "test-csrf-token";
const profile = {
  id: crypto.randomUUID(),
  email: "ada@example.com",
  display_name: "Ada",
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};
const unauthenticated = { error: { code: "AUTH_REQUIRED", message: "Sign in." } };

function backend(login: (request: Request) => Response) {
  let signedIn = false;
  server.use(
    http.get("*/api/v1/users/me", () =>
      signedIn ? HttpResponse.json(profile) : HttpResponse.json(unauthenticated, { status: 401 }),
    ),
    http.post("*/api/v1/auth/login", ({ request }) => {
      const response = login(request);
      signedIn = response.status === 204;
      return response;
    }),
  );
}

async function signIn() {
  const user = userEvent.setup();
  render(<AuthPage />);
  await user.type(await screen.findByLabelText("Email address"), profile.email);
  await user.type(screen.getByLabelText("Password"), "correct horse battery");
  await user.click(await screen.findByRole("button", { name: "Sign in" }));
}

describe("AuthPage", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it("signs in with the CSRF header and shows the account", async () => {
    backend((request) =>
      request.headers.get("X-CSRF-Token") === CSRF
        ? new HttpResponse(null, { status: 204 })
        : HttpResponse.json({ error: { code: "CSRF_FAILED", message: "No." } }, { status: 403 }),
    );
    await signIn();
    expect(await screen.findByRole("heading", { name: "Welcome, Ada" })).toBeInTheDocument();
    expect(screen.getByText(profile.email)).toBeInTheDocument();
  });

  it("shows the server error when the credentials are rejected", async () => {
    backend(() => HttpResponse.json(unauthenticated, { status: 401 }));
    await signIn();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Check your email and password and try again.",
    );
    expect(screen.getByRole("heading", { name: "Sign in to GatherX" })).toBeInTheDocument();
  });

  it("shows the page and the server error in Chinese", async () => {
    initI18n("zh-CN");
    try {
      backend(() => HttpResponse.json(unauthenticated, { status: 401 }));
      const user = userEvent.setup();
      render(<AuthPage />);
      await user.type(await screen.findByLabelText("电子邮箱"), profile.email);
      await user.type(screen.getByLabelText("密码"), "correct horse battery");
      await user.click(screen.getByRole("button", { name: "登录" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("请检查邮箱和密码后重试。");
      expect(screen.getByRole("heading", { name: "登录 GatherX" })).toBeInTheDocument();
    } finally {
      initI18n("en");
    }
  });
});
