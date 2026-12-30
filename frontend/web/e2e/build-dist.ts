import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * Build `dist` before every run. The production-CSP specs serve it, and a `dist` left from another
 * branch would otherwise be tested in place of this checkout.
 */
export default function buildDist() {
  const web = path.join(import.meta.dirname, "..");
  execFileSync(process.execPath, [path.join(web, "node_modules/vite/bin/vite.js"), "build"], {
    cwd: web,
    stdio: "inherit",
  });
}
