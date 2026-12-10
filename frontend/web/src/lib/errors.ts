import type { TranslationKey } from "./i18n";

/**
 * An error the user can read. It carries only `key`, the name of its text in frontend/shared/i18n;
 * components show it with t(errorKey(cause, fallback)) so it follows the active language.
 */
export class AppError extends Error {
  constructor(readonly key: TranslationKey) {
    super(key);
    this.name = "AppError";
  }
}

/** The key to show for any thrown value: its own key, or the generic fallback. */
export function errorKey(cause: unknown, fallback: TranslationKey): TranslationKey {
  return cause instanceof AppError ? cause.key : fallback;
}
