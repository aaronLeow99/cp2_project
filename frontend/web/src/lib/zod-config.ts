import { config as configureZod } from "zod/v4/core";

// The Web CSP blocks runtime code generation. Use the parser Zod already falls back to.
// Zod reads this setting when a schema is built, so this module must run before any schema
// module. src/lib/schemas.ts imports it first; every other file reaches the schemas through it.
configureZod({ jitless: true });
