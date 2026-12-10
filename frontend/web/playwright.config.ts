import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);

// e2e/smoke.spec.ts mocks the backend with page.route. Phase exit journeys (web-roadmap) must run
// against the real backend from `make dev`.
export default defineConfig({
  testDir: "e2e",
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:5173", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec vite",
    url: "http://localhost:5173",
    reuseExistingServer: !ci,
  },
});
