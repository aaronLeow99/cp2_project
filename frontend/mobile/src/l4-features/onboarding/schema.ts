import { onboardingSchema } from "../../lib/schemas";

/** First setup asks a username and 1 to 5 interests, and no region (ADR 0027). */
export const setupSchema = onboardingSchema.pick({ username: true, interests: true });
