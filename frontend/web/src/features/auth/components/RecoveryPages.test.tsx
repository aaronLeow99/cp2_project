import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import { sessionKeys } from "../api";
import { ForgotPasswordPage } from "./ForgotPasswordPage";
import { ResetPasswordPage } from "./ResetPasswordPage";
import { VerifyEmailPage } from "./VerifyEmailPage";

const CSRF = "test-csrf-token";
const TOKEN = "link-token_123";
const profile = {
  id: crypto.randomUUID(),
  email: "ada@example.com",
  email_verified: false,
  display_name: "Ada",
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};

type Call = { path: string; csrf: string | null; body: unknown };

/** Records every auth POST; `answer` gives the status for a path (default: success). */
function backend(answer: Record<string, number> = {}, signedIn = false) {
  const calls: Call[] = [];
  server.use(
    http.get("*/api/v1/users/me", () =>
      signedIn
        ? HttpResponse.json(profile)
        : HttpResponse.json({ error: { code: "AUTH_REQUIRED", message: "x" } }, { status: 401 }),
    ),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    http.post("*/api/v1/auth/:action", async ({ request, params }) => {
      const path = String(params.action);
      calls.push({ path, csrf: request.headers.get("X-CSRF-Token"), body: await request.json() });
      const defaults: Record<string, number> = {
        "forgot-password": 202,
        "resend-verification": 202,
        "verify-email": 204,
        "reset-password": 204,
      };
      const status = answer[path] ?? defaults[path] ?? 500;
      if (status === 202) return HttpResponse.json({ status: "accepted" }, { status });
      if (status === 204) return new HttpResponse(null, { status });
      return HttpResponse.json({ error: { code: "X", message: "x" } }, { status });
    }),
  );
  return calls;
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/forgot-password", element: <ForgotPasswordPage /> },
      { path: "/reset-password", element: <ResetPasswordPage /> },
      { path: "/verify-email", element: <VerifyEmailPage /> },
      { path: "/login", element: <p>Login page</p> },
      { path: "/", element: <p>Home page</p> },
    ],
    { initialEntries: [path] },
  );
  const { client } = renderWithProviders(<RouterProvider router={router} />);
  return { router, client };
}

beforeEach(() => {
  document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
});
afterEach(() => {
  document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
});

describe("ForgotPasswordPage", () => {
  it("shows an invalid address under the field and sends nothing", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderAt("/forgot-password");
    await user.type(screen.getByLabelText("Email address"), "ada.example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    const field = screen.getByLabelText("Email address");
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("Enter a valid email address.");
    expect(calls).toEqual([]);
  });

  it("asks for a reset link with the CSRF header and shows the same notice for any address", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderAt("/forgot-password");
    expect(screen.getByRole("heading", { name: "Forgot password?" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email address"), " ada@example.com ");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "If an account matches that email, we will send a reset link.",
    );
    expect(calls).toEqual([
      { path: "forgot-password", csrf: CSRF, body: { email: "ada@example.com" } },
    ]);
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
  });

  it("shows the rate limit message", async () => {
    backend({ "forgot-password": 429 });
    const user = userEvent.setup();
    renderAt("/forgot-password");
    await user.type(screen.getByLabelText("Email address"), "ada@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many emails requested. Try again in 15 minutes.",
    );
  });

  it("is translated into Chinese", () => {
    backend();
    initI18n("zh-CN");
    try {
      renderAt("/forgot-password");
      expect(screen.getByRole("heading", { name: "忘记密码？" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "发送重置链接" })).toBeInTheDocument();
    } finally {
      initI18n("en");
    }
  });
});

describe("ResetPasswordPage", () => {
  it("asks for a long enough password before sending", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderAt(`/reset-password#token=${TOKEN}`);
    await user.type(screen.getByLabelText("New password"), "short");
    await user.type(screen.getByLabelText("Confirm new password"), "short");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "Use at least 12 characters. This password is too short.",
    );
    expect(calls).toEqual([]);
  });

  it("takes the token from the fragment, removes it, and resets the password", async () => {
    const calls = backend();
    const user = userEvent.setup();
    const { router, client } = renderAt(`/reset-password#token=${TOKEN}`);
    await waitFor(() => expect(router.state.location.hash).toBe(""));
    expect(calls).toEqual([]);

    await user.type(screen.getByLabelText("New password"), "a new long password");
    await user.type(screen.getByLabelText("Confirm new password"), "a different password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(screen.getByText("The passwords do not match.")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm new password")).toHaveAttribute("aria-invalid", "true");
    expect(calls).toEqual([]);

    await user.clear(screen.getByLabelText("Confirm new password"));
    await user.type(screen.getByLabelText("Confirm new password"), "a new long password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Password reset. Sign in again.");
    expect(calls).toEqual([
      {
        path: "reset-password",
        csrf: CSRF,
        body: { token: TOKEN, password: "a new long password" },
      },
    ]);
    expect(client.getQueryData(sessionKeys.session)).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("asks for a new link when the backend rejects the token", async () => {
    backend({ "reset-password": 422 });
    const user = userEvent.setup();
    renderAt(`/reset-password#token=${TOKEN}`);
    await user.type(screen.getByLabelText("New password"), "a new long password");
    await user.type(screen.getByLabelText("Confirm new password"), "a new long password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This link is invalid, expired, or already used. Request a new one.",
    );
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it("shows the unusable link message without a token", () => {
    backend();
    renderAt("/reset-password");
    expect(screen.getByRole("alert")).toHaveTextContent("This link is invalid");
    expect(screen.queryByRole("button", { name: "Reset password" })).not.toBeInTheDocument();
  });

  it("keeps a server failure distinct from an unusable link", async () => {
    backend({ "reset-password": 503 });
    const user = userEvent.setup();
    renderAt(`/reset-password#token=${TOKEN}`);
    await user.type(screen.getByLabelText("New password"), "a new long password");
    await user.type(screen.getByLabelText("Confirm new password"), "a new long password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not send your request. Try again.",
    );
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
  });
});

describe("VerifyEmailPage", () => {
  it("uses the link only when the button is pressed", async () => {
    const calls = backend();
    const user = userEvent.setup();
    const { router } = renderAt(`/verify-email#token=${TOKEN}`);
    await waitFor(() => expect(router.state.location.hash).toBe(""));
    expect(screen.getByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    expect(calls).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Email verified.");
    expect(calls).toEqual([{ path: "verify-email", csrf: CSRF, body: { token: TOKEN } }]);
    // Signed out: the next step is signing in.
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("continues to the app when signed in", async () => {
    backend({}, true);
    const user = userEvent.setup();
    renderAt(`/verify-email#token=${TOKEN}`);
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByRole("link", { name: "Continue" })).toHaveAttribute("href", "/");
  });

  it("offers a new link when the token is rejected", async () => {
    const calls = backend({ "verify-email": 422 });
    const user = userEvent.setup();
    renderAt(`/verify-email#token=${TOKEN}`);
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This link is invalid");
    await user.type(screen.getByLabelText("Email address"), "ada@example.com");
    await user.click(screen.getByRole("button", { name: "Resend verification email" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "If this email needs verification, we will send a link.",
    );
    expect(calls.at(-1)).toEqual({
      path: "resend-verification",
      csrf: CSRF,
      body: { email: "ada@example.com" },
    });
  });

  it("checks the resend address before sending", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderAt("/verify-email");
    await user.click(screen.getByRole("button", { name: "Resend verification email" }));
    expect(screen.getByLabelText("Email address")).toHaveAccessibleDescription(
      "Fill in this field.",
    );
    expect(calls).toEqual([]);
  });

  it("prefills the resend form for a signed-in user without a link", async () => {
    backend({}, true);
    renderAt("/verify-email");
    await waitFor(() => expect(screen.getByLabelText("Email address")).toHaveValue(profile.email));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back to sign in" })).not.toBeInTheDocument();
  });
});
