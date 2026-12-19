import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const web = path.join(import.meta.dirname, "..");
const dist = path.join(web, "dist");
const csp =
  "default-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss:; frame-ancestors 'none'";

/** Serve production resources with the policy in web_architecture §14. */
export async function useProductionCsp(page: Page) {
  if (!existsSync(path.join(dist, "index.html"))) {
    execFileSync(process.execPath, [path.join(web, "node_modules/vite/bin/vite.js"), "build"], {
      cwd: web,
    });
  }
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.resourceType() === "document") {
      return route.fulfill({
        path: path.join(dist, "index.html"),
        headers: { "Content-Security-Policy": csp },
      });
    }
    const name = new URL(request.url()).pathname;
    if (name === "/theme-init.js" || /^\/assets\/[\w.-]+$/.test(name)) {
      return route.fulfill({ path: path.join(dist, name) });
    }
    return route.fallback();
  });
  await page.addInitScript(() => {
    const violations: string[] = [];
    Object.defineProperty(window, "gatherxCspViolations", { value: violations });
    document.addEventListener("securitypolicyviolation", (event) => {
      violations.push(`${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}`);
    });
  });
}

export async function expectNoCspViolations(page: Page) {
  // Sonner mounts its live region lazily. Its positioned list appears when a toast is shown.
  await expect(
    page.locator('section[data-react-aria-top-layer][aria-live="polite"]'),
  ).toBeAttached();
  await expect(page.locator('link[rel="stylesheet"][href^="/assets/toast-"]')).toBeAttached();
  expect(await page.evaluate(() => Reflect.get(window, "gatherxCspViolations"))).toEqual([]);
}
