import { currentPassword, onboardingSchema, resetPasswordSchema } from "../../lib/schemas";

export const usernameSchema = onboardingSchema.pick({ username: true });

/** The current password, then the new one twice. */
export const passwordChangeSchema = resetPasswordSchema.safeExtend({ current: currentPassword });

/** What the server stores: a name that differs only in capitals or spaces is the same name. */
export const sameUsername = (typed: string, saved: string | null | undefined): boolean => typed.trim().toLowerCase() === saved;

/** When the username may change again, or null when it may change now. */
export function nextUsernameChange(changeableAt: string | null | undefined, now: number): string | null {
  return changeableAt && Date.parse(changeableAt) > now ? changeableAt : null;
}
