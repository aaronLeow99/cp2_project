import { z } from "zod";
import { username } from "./fields";
import { schemaMessages as m } from "./messages";

export const MAX_INTERESTS = 5;

/** An interest is a category only: onboarding asks no level (ADR 0026, PR 6). */
export const interestSchema = z.object({
  category_id: z.string().min(1),
});

/** /onboarding (T-W1.06): username, home area (picked through its state), 1 to 5 interests. */
export const onboardingSchema = z.object({
  username,
  state_id: z.string().min(1, m.area),
  home_area_id: z.string().min(1, m.area),
  interests: z
    .array(interestSchema)
    .min(1, m.interests)
    .max(MAX_INTERESTS, m.interests)
    .refine(
      (interests) => new Set(interests.map((i) => i.category_id)).size === interests.length,
      m.interests,
    ),
});
export type OnboardingValues = z.infer<typeof onboardingSchema>;
