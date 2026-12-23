import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);
// Demo screenshots use the local API's configured Web origin.
const demo = !ci && process.env.DEMO_SCREENSHOTS === "1";
const port = demo ? 5173 : 4175;
const baseURL = `http://localhost:${port}`;

// e2e/smoke.spec.ts mocks the backend with page.route. Phase exit journeys (web-roadmap) must run
// against the real backend from `make dev`.
export default defineConfig({
  testDir: "e2e",
  // A new production build for every run: the CSP specs serve dist (e2e/production-csp.ts).
  globalSetup: "./e2e/build-dist.ts",
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec vite --port ${port}`,
    env: { GATHERX_E2E: "1", GATHERX_E2E_SHARE_ORIGIN: "http://127.0.0.1:4176" },
    url: baseURL,
    reuseExistingServer: demo,
  },
});
