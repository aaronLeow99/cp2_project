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

/** The bounds of a group poll (ADR 0011, T-W4.05); the backend enforces the same ones. */
export const POLL_LIMITS = { question: 200, option: 80, optionsMin: 2, optionsMax: 6 } as const;

/** Deadline presets of the start-poll form; the page turns one into an absolute `closes_at`. */
export const pollDeadline = z.enum(["none", "hour", "day", "start"]);
export type PollDeadline = z.infer<typeof pollDeadline>;

const hasControl = (text: string) =>
  [...text].some((char) => char.charCodeAt(0) < 32 && !"\t\n\r".includes(char));

function pollText(max: number) {
  return z
    .string()
    .trim()
    .refine((text) => text.length > 0, m.required)
    .refine((text) => [...text].length <= max, m.tooLong)
    .refine((text) => !hasControl(text), m.required);
}

/** Options are compared the way the backend does: NFKC, trimmed, case-folded. */
export function pollOptionKey(label: string) {
  return label.normalize("NFKC").trim().toLowerCase();
}

/**
 * The start-poll form. A blank option is ignored (the form keeps spare rows); what remains must
 * be 2 to 6 distinct options. `pollPayload` turns a valid form into the request.
 */
export const pollForm = z.object({
  question: pollText(POLL_LIMITS.question),
  options: z.array(z.object({ label: z.string() })).superRefine((rows, ctx) => {
    const seen = new Set<string>();
    let filled = 0;
    rows.forEach((row, index) => {
      if (!row.label.trim()) return;
      filled += 1;
      const result = pollText(POLL_LIMITS.option).safeParse(row.label);
      if (!result.success) {
        const [issue] = result.error.issues;
        ctx.addIssue({ code: "custom", path: [index, "label"], message: issue?.message ?? m.required });
        return;
      }
      const key = pollOptionKey(row.label);
      if (seen.has(key))
        ctx.addIssue({ code: "custom", path: [index, "label"], message: m.pollDuplicate });
      seen.add(key);
    });
    if (filled < POLL_LIMITS.optionsMin || filled > POLL_LIMITS.optionsMax)
      ctx.addIssue({ code: "custom", message: m.pollOptions });
  }),
  deadline: pollDeadline,
});
export type PollFormInput = z.infer<typeof pollForm>;

/** The trimmed question and options of a valid form (blank options dropped). */
export function pollPayload(form: PollFormInput) {
  return {
    question: form.question.trim(),
    options: form.options.map((row) => row.label.trim()).filter(Boolean),
  };
}
