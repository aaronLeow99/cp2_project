// The form of Edit profile (A1.10, ui-spec 11). No React Native APIs, so tests/mobile/profile.test.mjs can load it.
import type { components } from "@gatherx/api-client";
import { profileEditSchema } from "../../lib/schemas";
import { z } from "zod";

export const editSchema = profileEditSchema.extend({
  /** A region's id, or null for no location. */
  profile_location_id: z.string().nullable(),
});
export type EditValues = z.infer<typeof editSchema>;

type ProfilePatch = components["schemas"]["ProfilePatch"];

/** Only what the user changed is sent, so a change made on another device meanwhile stays. */
export function profilePatch(values: EditValues, changed: Partial<Record<keyof EditValues, unknown>>): ProfilePatch {
  return Object.fromEntries(Object.entries(values).filter(([key]) => changed[key as keyof EditValues]));
}
