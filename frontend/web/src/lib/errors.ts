import { translate, type TranslationKey } from "./i18n";

/**
 * An error the user can read. `key` names its text in frontend/shared/i18n; `message` is that text
 * in the language active when it was thrown, so code that only shows `message` stays readable.
 */
export class AppError extends Error {
  constructor(readonly key: TranslationKey) {
    super(translate(key));
    this.name = "AppError";
  }
}

/** The key to show for any thrown value: its own key, or the generic fallback. */
export function errorKey(cause: unknown, fallback: TranslationKey): TranslationKey {
  return cause instanceof AppError ? cause.key : fallback;
}
