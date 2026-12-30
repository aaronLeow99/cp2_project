// Requests the sign-in screens make before there is a session (the web's features/auth/api.ts):
// a password-reset mail and a new verification mail. The backend answers the same whether or not
// the address has an account. The links in those mails open the web page in the browser.
import { createApiClient } from "@gatherx/api-client";

import { AppError } from "../../lib/errors";
import { request } from "./transport";

type EmailPath = "/api/v1/auth/resend-verification" | "/api/v1/auth/forgot-password";

export function createAuthApi(baseUrl: string) {
  const api = createApiClient(baseUrl);

  async function requestEmail(path: EmailPath, email: string): Promise<void> {
    const { response } = await request((signal) =>
      api.POST(path, { body: { email }, credentials: "omit", signal }),
    );
    if (response.status === 422) throw new AppError("errors:auth.emailInvalid");
    if (response.status === 429) throw new AppError("errors:auth.tooManyEmails");
    if (response.status !== 202) throw new AppError("errors:auth.requestFailed");
  }

  return {
    forgotPassword: (email: string) => requestEmail("/api/v1/auth/forgot-password", email),
    resendVerification: (email: string) => requestEmail("/api/v1/auth/resend-verification", email),
  };
}
