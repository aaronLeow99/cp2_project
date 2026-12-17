import { defineConfig, devices } from "@playwright/test";

// Local only. Start the API on 8000 with the same disposable database as the fixtures.
export default defineConfig({
  testDir: "e2e-real",
  retries: 0,
  timeout: 120_000,
  use: { baseURL: "http://localhost:5173", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec vite --port 5173",
    env: { GATHERX_E2E: "1" },
    url: "http://localhost:5173/",
  },
});
