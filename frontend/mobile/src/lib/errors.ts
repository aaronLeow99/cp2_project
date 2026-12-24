// Errors the user can read carry a translation key (frontend/shared/i18n/src/keys.ts); screens
// show them with t(errorKey(cause, fallback)). No React Native APIs here.
import { AppError, errorKey, type TranslationKey } from "@gatherx/i18n/keys";

export { AppError, errorKey };
export type { TranslationKey };

/** Thrown when a request got no answer (offline, timeout, DNS): worth one automatic retry. */
export class NetworkError extends AppError {
  constructor() {
    super("errors:network.unreachable");
    this.name = "NetworkError";
  }
}

/** The session is gone: the signed-in gate sends the app to the sign-in screen. */
export class SessionRequired extends AppError {
  constructor() {
    super("errors:session.required");
    this.name = "SessionRequired";
  }
}

/** Query retry rule: once after a network failure, never after an answer from the server. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  return error instanceof NetworkError && failureCount < 1;
}