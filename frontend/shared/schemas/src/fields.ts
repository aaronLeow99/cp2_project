import { z } from "zod";
import { schemaMessages as m } from "./messages";

/** A trimmed, non-empty text of at most `max` characters. */
export function requiredText(max: number) {
  return z.string().trim().min(1, m.required).max(max, m.tooLong);
}

/**
 * A light email check; the backend has the full rule (system_design 15.1). Like the browser's
 * own type="email" check, it only catches obvious typos.
 */
export const email = requiredText(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, m.email);

/** A password being checked (sign-in): any non-empty value up to the backend limit. */
export const currentPassword = z.string().min(1, m.required).max(128, m.tooLong);

/** A new password: 12 to 128 characters, as the backend requires. */
export const newPassword = z.string().min(1, m.required).min(12, m.newPassword).max(128, m.tooLong);

/** Stored lowercase, 3 to 20 of a-z, 0-9 and _ (system_design 6.1); typed text is lowercased. */
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, m.required)
  .regex(/^[a-z0-9_]{3,20}$/, m.username);
