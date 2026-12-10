import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach } from "vitest";
import { initI18n } from "../lib/i18n";
import { server } from "./server";

// Tests assert English text.
initI18n("en");

// Listen before any test module loads: openapi-fetch binds globalThis.fetch when a client is
// created at import time (src/lib/api.ts), so a later listen() would miss those requests.
server.listen({ onUnhandledFrame: "error" });
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
