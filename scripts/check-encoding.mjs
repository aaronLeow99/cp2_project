import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const textExtensions = new Set([
  ".adoc",
  ".bash",
  ".cjs",
  ".cmd",
  ".conf",
  ".css",
  ".csv",
  ".gql",
  ".graphql",
  ".html",
  ".ini",
  ".js",
  ".json",
  ".jsonc",
  ".jsx",
  ".lock",
  ".mako",
  ".md",
  ".mdx",
  ".mjs",
  ".ps1",
  ".py",
  ".pyi",
  ".rst",
  ".sh",
  ".sql",
  ".svg",
  ".toml",
  ".ts",
  ".tsx",
  ".txt",
  ".xml",
  ".yaml",
  ".yml",
]);
const textNames = new Set([
  ".dockerignore",
  ".editorconfig",
  ".env.example",
  ".gitattributes",
  ".git-blame-ignore-revs",
  ".gitignore",
  ".gitkeep",
  ".prettierignore",
  "Dockerfile",
  "Makefile",
]);
// Common UTF-8/Windows-1252 decoding artifacts, C1 controls and replacement characters.
// The UTF-8 decoder also emits a replacement character for malformed bytes.
const mojibake =
  /\u00C2|\u00C3|\u00E2\u20AC|\u00F0\u0178|[\u0080-\u009F\uFFFD]/gu;

const paths = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  },
).split("\0");

let files = 0;
let findings = 0;
for (const name of new Set(paths)) {
  // An allowlist leaves binary assets such as PNGs and fonts out of the text scan.
  if (
    !textExtensions.has(extname(name).toLowerCase()) &&
    !textNames.has(basename(name))
  )
    continue;
  const path = resolve(root, name);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) continue;

  files += 1;
  const lines = readFileSync(path, "utf8").split(/\r\n|\n|\r/);
  for (const [index, line] of lines.entries()) {
    const matches = line.match(mojibake);
    if (!matches) continue;
    findings += 1;
    const markers = [...new Set(matches)].map((match) =>
      [...match]
        .map(
          (char) =>
            `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`,
        )
        .join(" "),
    );
    console.error(
      `${name}:${index + 1}: possible encoding damage (${markers.join(", ")})`,
    );
  }
}

if (findings) {
  console.error(
    `Encoding check failed on ${findings} line(s). Save the original text as UTF-8.`,
  );
  process.exitCode = 1;
} else {
  console.log(`Encoding check passed (${files} text files).`);
}
