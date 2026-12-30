import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: "jsdom",
      // A secure origin, so the __Host- CSRF cookie is accepted as in a real browser.
      environmentOptions: { jsdom: { url: "https://localhost/" } },
      setupFiles: ["./src/test/setup.ts"],
      // The code shared with the App has its tests beside it and no test runner of its own.
      include: ["src/**/*.test.{ts,tsx}", "eslint-rules.test.ts", "../shared/*/src/**/*.test.ts"],
      // Load CSS so src/styles/tokens.test.ts can read files with ?raw (otherwise empty strings).
      css: true,
    },
  }),
);
