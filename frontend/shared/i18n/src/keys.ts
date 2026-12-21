// Translation keys and errors that carry one (moved from the web's lib/i18n.ts and lib/errors.ts
// for the Android app, A1.01). No browser or React APIs here.
import type { Resources } from "./index";

type Leaves<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Any translation key, always written with its namespace: `namespace:dotted.key`. */
export type TranslationKey = {
  [N in keyof Resources & string]: `${N}:${Leaves<Resources[N]>}`;
}[keyof Resources & string];

/**
 * An error the user can read. It carries only `key`, the name of its text in frontend/shared/i18n;
 * components show it with t(errorKey(cause, fallback)) so it follows the active language.
 */
export class AppError extends Error {
  // A declared field, not a constructor parameter property: Node's type stripping (the Android
  // app's node tests) does not support parameter properties.
  readonly key: TranslationKey;

  constructor(key: TranslationKey) {
    super(key);
    this.key = key;
    this.name = "AppError";
  }
}

/** The key to show for any thrown value: its own key, or the generic fallback. */
export function errorKey(
  cause: unknown,
  fallback: TranslationKey,
): TranslationKey {
  return cause instanceof AppError ? cause.key : fallback;
}
