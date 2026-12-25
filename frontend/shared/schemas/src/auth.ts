import { z } from "zod";
import { currentPassword, email, newPassword, requiredText } from "./fields";
import { schemaMessages as m } from "./messages";

/** One input for email or username (T-W1.06). */
export const signInSchema = z.object({
  identifier: requiredText(254),
  password: currentPassword,
});
export type SignInValues = z.infer<typeof signInSchema>;

/** The login body: a value with @ is an email, anything else a username (owner, 2026-12-11). */
export function signInBody({ identifier, password }: SignInValues) {
  return identifier.includes("@")
    ? { email: identifier, password }
    : { username: identifier, password };
}

export const registerSchema = z.object({
  display_name: requiredText(100),
  email,
  password: newPassword,
});
export type RegisterValues = z.infer<typeof registerSchema>;

/** Forgot password and resend verification: an email address only. */
export const emailOnlySchema = z.object({ email });
export type EmailOnlyValues = z.infer<typeof emailOnlySchema>;

export const resetPasswordSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((values) => values.password === values.confirm, {
    message: m.passwordMismatch,
    path: ["confirm"],
  });
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

/** Settings: a new password, with the current one (INV-30). */
export const changePasswordSchema = z
  .object({ current: currentPassword, password: newPassword, confirm: z.string() })
  .refine((values) => values.password === values.confirm, {
    message: m.passwordMismatch,
    path: ["confirm"],
  });
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

/** Settings: the password that confirms deleting the account (ADR 0028). */
export const deleteAccountSchema = z.object({ password: currentPassword });
export type DeleteAccountValues = z.infer<typeof deleteAccountSchema>;
