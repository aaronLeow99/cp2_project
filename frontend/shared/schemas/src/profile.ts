import { z } from "zod";
import { schemaMessages as m } from "./messages";

export const profileEditSchema = z.object({
  display_name: z
    .string()
    .trim()
    .min(1, m.required)
    .refine((value) => [...value].length <= 100, m.tooLong),
  bio: z
    .string()
    .trim()
    .refine((value) => [...value].length <= 160, m.tooLong),
});

export type ProfileEditValues = z.infer<typeof profileEditSchema>;

/** The same with the optional location (ADR 0027): a region id, or "" for none. */
export const profileDetailsSchema = profileEditSchema.extend({
  profile_location_id: z.string(),
});

export type ProfileDetailsValues = z.infer<typeof profileDetailsSchema>;
