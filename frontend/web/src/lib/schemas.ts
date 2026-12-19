// The only way into @gatherx/schemas (an ESLint rule bans the direct import). The first line makes
// sure Zod is configured for the Web CSP before the shared schema modules create their schemas,
// and keeps Zod out of the first screen: it loads with the first route that builds a form.
import "./zod-config";

export * from "@gatherx/schemas";
