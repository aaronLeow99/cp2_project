import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { toast } from "sonner";
import { resources } from "@gatherx/i18n";
import { afterAll, afterEach } from "vitest";
import { initI18n } from "../lib/i18n";
import { FakeIntersectionObserver } from "./intersection";
import { server } from "./server";

// jsdom has no IntersectionObserver (For You view events).
globalThis.IntersectionObserver ??=
  FakeIntersectionObserver as unknown as typeof IntersectionObserver;

// jsdom has no matchMedia: a light OS and a phone-width window unless a test stubs it (the
// signed-in shell applies the saved theme, T-W1.07). Node-only test files have no window.
if (typeof window !== "undefined")
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;

// Tests assert English text.
await initI18n("en", resources);

// Listen before any test module loads: openapi-fetch binds globalThis.fetch when a client is
// created at import time (src/lib/api.ts), so a later listen() would miss those requests.
server.listen({ onUnhandledFrame: "error" });
afterEach(() => {
  cleanup();
  // sonner keeps toasts in module state; clear them so one test's toast never reaches the next.
  toast.dismiss();
  server.resetHandlers();
});
afterAll(() => server.close());
