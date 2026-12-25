// The account's own requests (A1.10, D-39): a new username, a new password, and deleting the account (ADR 0028).
// The server decides; the App only says what its answer means.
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

/** Deleting the account: these texts are the web's. */
export const DELETE_WRONG_PASSWORD = "settings:password.wrong" satisfies TranslationKey;
const DELETE_TOO_MANY = "settings:password.tooMany" satisfies TranslationKey;

/** The person still hosts these activities (409): each one is cancelled or ends first (ADR 0028). */
export class HostingNotEnded extends AppError {
  readonly activities: Schemas["HostingNotEndedEnvelope"]["activities"];
  constructor(activities: Schemas["HostingNotEndedEnvelope"]["activities"]) {
    super("settings:delete.hosting.title");
    this.activities = activities;
  }
}

/** Whether the server refused with a reason, so the account is surely still there. */
export const refusedDeletion = (cause: unknown): boolean =>
  cause instanceof HostingNotEnded || (cause instanceof AppError && (cause.key === DELETE_WRONG_PASSWORD || cause.key === DELETE_TOO_MANY));

/** `authorizeDeletion` accepts an answer that comes after the login has ended (controller.ts). */
export function createAccountApi(baseUrl: string, authorize: Authorize, authorizeDeletion: Authorize) {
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
    /** For good. The same five tries in 15 minutes as for the password. */
    async deleteAccount(password: string): Promise<void> {
      const { error, response } = await authorizeDeletion((token) =>
        request((signal) => api.DELETE("/api/v1/users/me", { body: { password }, headers: bearer(token), credentials: "omit", signal })),
      );
      if (response.ok) return;
      if (response.status === 429) throw new AppError(DELETE_TOO_MANY);
      if (apiErrorCode(error) === "WRONG_PASSWORD") throw new AppError(DELETE_WRONG_PASSWORD);
      if (error && typeof error === "object" && "activities" in error) throw new HostingNotEnded(error.activities);
      throw new AppError("settings:delete.failed");
    },
  };
}
