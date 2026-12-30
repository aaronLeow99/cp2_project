// Initial JS budget (web_architecture §14): the entry script and the chunks index.html preloads
// with it, gzipped, must stay under 250 kB. Run after `pnpm build`: `pnpm --filter web size`.
// Lazy route chunks load later and are not counted.
import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET_KB = 250;
const dist = path.join(import.meta.dirname, "..", "dist");
const html = readFileSync(path.join(dist, "index.html"), "utf8");
const files = [
  ...html.matchAll(/<script[^>]+type="module"[^>]+src="([^"]+\.js)"/g),
  ...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g),
].map((match) => match[1]);

if (files.length === 0) {
  console.error("No entry script found in dist/index.html. Run `pnpm --filter web build` first.");
  process.exit(1);
}

let total = 0;
for (const file of files) {
  const size = gzipSync(readFileSync(path.join(dist, file))).length / 1000;
  total += size;
  console.log(`${file}  ${size.toFixed(2)} kB gzip`);
}
const verdict = total <= BUDGET_KB ? "within" : "over";
console.log(`Initial JS: ${total.toFixed(2)} kB gzip, ${verdict} the ${BUDGET_KB} kB budget.`);
if (total > BUDGET_KB) process.exit(1);
