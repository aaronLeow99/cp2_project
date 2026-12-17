import { z } from "zod";
import { interestSchema } from "./onboarding";

export const MAX_CATEGORY_PINS = 3;

export const categorySelectionSchema = z
  .object({
    interests: z.array(interestSchema).min(1),
    pins: z.array(z.string().min(1)).min(1).max(MAX_CATEGORY_PINS),
  })
  .refine(({ interests, pins }) => {
    const ids = new Set(interests.map(({ category_id }) => category_id));
    return (
      ids.size === interests.length &&
      new Set(pins).size === pins.length &&
      pins.every((id) => ids.has(id))
    );
  });

export type CategorySelection = z.infer<typeof categorySelectionSchema>;
