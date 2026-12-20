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
