// The only way into @gatherx/schemas (the web's rule, frontend/web/src/lib/schemas.ts). The first
// line configures Zod before the shared schema modules create their schemas.
import "./zod-config";

export * from "@gatherx/schemas";
