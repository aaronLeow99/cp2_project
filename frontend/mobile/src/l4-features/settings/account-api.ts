// The account's own requests (A1.10, D-39): a new username and a new password. The server decides; the
// App only says what its answer means.
import { createApiClient, type components } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";

import { AppError, type TranslationKey } from "../../lib/errors";
import { request } from "../auth/transport";

type Schemas = components["schemas"];
type Authorize = <T extends { response: Response }>(send: (token: string) => Promise<T>) => Promise<T>;

/** Also for reserved and former names: the server does not say which. */
export const USERNAME_TAKEN = "errors:onboarding.usernameTaken" satisfies TranslationKey;
export const USERNAME_TOO_SOON = "app:account.usernameTooSoon" satisfies TranslationKey;
export const WRONG_PASSWORD = "app:account.wrongPassword" satisfies TranslationKey;

const CODES: Record<string, TranslationKey> = {
  USERNAME_TAKEN,
  USERNAME_CHANGE_TOO_SOON: USERNAME_TOO_SOON,
  WRONG_PASSWORD,
};

/** What a refused request says: its code first, then too many attempts, then the general text. */
const refused = (response: Response, error: unknown, tooMany: TranslationKey, failed: TranslationKey) =>
  new AppError(CODES[apiErrorCode(error) ?? ""] ?? (response.status === 429 ? tooMany : failed));

export function createAccountApi(baseUrl: string, authorize: Authorize) {
  const api = createApiClient(baseUrl);
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  return {
    async changeUsername(username: string): Promise<Schemas["Profile"]> {
      const { data, error, response } = await authorize((token) =>
        request((signal) => api.PUT("/api/v1/users/me/username", { body: { username }, headers: bearer(token), credentials: "omit", signal })),
      );
      if (!data) throw refused(response, error, "errors:auth.tooManyAttempts", "app:account.usernameFailed");
      return data;
    },
    /** This login stays and every other one ends. The server allows 5 tries in 15 minutes. */
    async changePassword(body: Schemas["PasswordChange"]): Promise<void> {
      const { error, response } = await authorize((token) =>
        request((signal) => api.POST("/api/v1/auth/change-password", { body, headers: bearer(token), credentials: "omit", signal })),
      );
      if (!response.ok) throw refused(response, error, "app:account.passwordTooMany", "app:account.passwordFailed");
    },
  };
}
