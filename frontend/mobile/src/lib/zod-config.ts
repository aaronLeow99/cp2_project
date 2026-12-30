import { config as configureZod } from "zod/v4/core";

// The same setting as the web: use the parser Zod already falls back to, never runtime code
// generation (the web's CSP forbids it; Hermes gains nothing from it). Zod reads this when a schema
// is built, so this module must run before any schema module. `lib/schemas.ts` imports it first.
configureZod({ jitless: true });
