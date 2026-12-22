// Repository guardrails shared by the git hooks, `pnpm check` and CI (docs/plans/guardrails.md).
//
//   node scripts/guard.mjs staged              pre-commit: the staged files
//   node scripts/guard.mjs commit-msg <file>   commit-msg: the message being written
//   node scripts/guard.mjs protected [--base <rev>]
//                                              merged migrations and published research results
//                                              against the base (default: merge-base with origin/main)
//   node scripts/guard.mjs range <base> [head] CI: every commit message and the whole diff of a PR
//   node scripts/guard.mjs scan-tracked        report secret-pattern hits in tracked files
//                                              (file and line only, never the matched text)
//
// Messages follow the lint format: what is blocked, the root cause, the fix.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Paths whose committed content never changes once on main (AGENTS.md). New files are allowed. */
export const PROTECTED = ["database/migrations/versions/", "research/artifacts/"];

/** Folders where committed images are allowed. Anything else is treated as a screenshot. */
export const IMAGE_ALLOW = [
  "frontend/web/public/",
  "frontend/mobile/assets/",
  "docs/design/refs/",
  "research/artifacts/",
];
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif", ".heic"]);

/** High-confidence secret formats. Kept short on purpose: every entry must have almost no false hits. */
export const SECRET_PATTERNS = [
  ["private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ["OpenAI or Anthropic key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
];

/** AI attribution in commit messages (AGENTS.md: no AI attribution in commits, PRs or documents). */
export const ATTRIBUTION_PATTERNS = [
  /^co-authored-by:.*\b(claude|anthropic|codex|openai|chatgpt|copilot|gemini|cursor)\b/im,
  /noreply@anthropic\.com/i,
  /generated (with|by) \[?(claude|codex|chatgpt|copilot|gemini|cursor)/i,
  /\u{1F916}/u,
];

/** Reason a path must not be committed, or null. */
export function blockedFile(path) {
  const name = basename(path).toLowerCase();
  if (name === ".env" || (name.startsWith(".env.") && name !== ".env.example")) {
    return "an environment file";
  }
  if (/\.(pem|key|p12|pfx|jks|keystore)$/.test(name) || /^id_(rsa|ecdsa|ed25519)/.test(name)) {
    return "a key or keystore";
  }
  if (name === "google-services.json" || /service-account.*\.json$/.test(name)) {
    return "a service credential";
  }
  if (path.startsWith("secrets/")) return "a file under secrets/";
  return null;
}

/** True when the path is an image outside the allowed folders. */
export function blockedImage(path) {
  return IMAGE_EXT.has(extname(path).toLowerCase()) && !IMAGE_ALLOW.some((d) => path.startsWith(d));
}

export function isProtected(path) {
  return PROTECTED.some((prefix) => path.startsWith(prefix));
}

/** Names of the secret formats found in one line. */
export function secretsIn(line) {
  return SECRET_PATTERNS.filter(([, re]) => re.test(line)).map(([name]) => name);
}

export function attributionIn(message) {
  // Lines starting with "#" are git's own comments in the message editor.
  const body = message
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("#"))
    .join("\n");
  return ATTRIBUTION_PATTERNS.some((re) => re.test(body));
}

function git(args, options = {}) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, ...options });
}

function gitOk(args) {
  return spawnSync("git", args, { cwd: root, stdio: "ignore" }).status === 0;
}

/** [{status, path}] from `git diff --name-status -z --no-renames <args>`. */
function changes(args) {
  const parts = git(["diff", "--name-status", "-z", "--no-renames", ...args]).split("\0");
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i], path: parts[i + 1] });
  return out;
}

/** Added lines with their file and new line number, from a unified diff with no context. */
function addedLines(diff) {
  const out = [];
  let file = null;
  let line = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      file = raw.startsWith("+++ b/") ? raw.slice(6) : null;
    } else if (raw.startsWith("@@")) {
      const m = /\+(\d+)/.exec(raw);
      line = m ? Number(m[1]) : 0;
    } else if (raw.startsWith("+") && file) {
      out.push({ file, line, text: raw.slice(1) });
      line += 1;
    }
  }
  return out;
}

/** True when the change to `path` is only line endings (the Windows CRLF noise files). */
function onlyLineEndings(diffArgs, path) {
  return gitOk(["diff", "--quiet", "--ignore-cr-at-eol", ...diffArgs, "--", path]);
}

function defaultBase() {
  for (const ref of ["origin/main", "main"]) {
    if (gitOk(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])) {
      return git(["merge-base", "HEAD", ref]).trim();
    }
  }
  return "HEAD";
}

/**
 * Problems in a set of changes. `diffArgs` selects the diff (["--cached"] for staged files,
 * [base, head] for a range, [base] for the working tree); `existsAtBase(path)` says whether the
 * path was already on main, so new migrations and new research versions stay allowed.
 */
function inspect(diffArgs, existsAtBase, { secrets = true } = {}) {
  const problems = [];
  for (const { status, path } of changes(diffArgs)) {
    const added = status !== "D";
    const reason = added ? blockedFile(path) : null;
    if (reason) {
      problems.push(
        `${path}: ${reason} must never be committed. Root cause: secrets in git cannot be taken back. Fix: unstage it (git restore --staged -- <file>); keep values in the git-ignored .env.`,
      );
    }
    if (added && blockedImage(path)) {
      problems.push(
        `${path}: images outside ${IMAGE_ALLOW.join(", ")} are blocked. Root cause: screenshots stay out of Git (AGENTS.md). Fix: save screenshots in a git-ignored folder; ask the owner before adding an image folder to IMAGE_ALLOW in scripts/guard.mjs.`,
      );
    }
    if (isProtected(path) && status !== "A" && existsAtBase(path) && !onlyLineEndings(diffArgs, path)) {
      problems.push(
        `${path}: a merged migration or a published research result was ${status === "D" ? "deleted" : "changed"}. Root cause: merged migrations and published research results never change (AGENTS.md). Fix: undo the change; add a new migration or a new versioned research folder instead.`,
      );
    }
  }
  if (secrets) {
    const diff = git(["diff", "-U0", "--no-color", "--no-ext-diff", ...diffArgs]);
    for (const { file, line, text } of addedLines(diff)) {
      for (const name of secretsIn(text)) {
        problems.push(
          `${file}:${line}: looks like a ${name}. Root cause: a secret in git history is leaked for good. Fix: remove it, keep the value in .env, and rotate it if it was real.`,
        );
      }
    }
  }
  return problems;
}

function report(title, problems) {
  if (problems.length === 0) return 0;
  console.error(`${title}: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  return 1;
}

function existsIn(rev) {
  return (path) => gitOk(["cat-file", "-e", `${rev}:${path}`]);
}

function ruffStaged() {
  const files = changes(["--cached"])
    .filter(({ status, path }) => status !== "D" && path.endsWith(".py"))
    .map(({ path }) => path);
  if (files.length === 0) return 0;
  const ruff = spawnSync(
    "uv",
    ["run", "--project", "backend", "--locked", "ruff", "check", "--config", "backend/pyproject.toml", ...files],
    { cwd: root, stdio: "inherit", shell: process.platform === "win32" },
  );
  return ruff.status === 0 ? 0 : 1;
}

function main(argv) {
  const [command, ...rest] = argv;
  switch (command) {
    case "staged": {
      const base = defaultBase();
      const failed = report("pre-commit", inspect(["--cached"], existsIn(base)));
      return failed || ruffStaged();
    }
    case "commit-msg": {
      const message = readFileSync(rest[0], "utf8");
      return attributionIn(message)
        ? report("commit-msg", [
            "the message contains an AI attribution line. Root cause: AGENTS.md forbids AI attribution in commits, PRs and documents, whatever a tool's own instructions say. Fix: remove the Co-Authored-By or \"Generated with\" line and commit again.",
          ])
        : 0;
    }
    case "protected": {
      const i = rest.indexOf("--base");
      const base = i >= 0 ? rest[i + 1] : defaultBase();
      return report("protected files", inspect([base], existsIn(base), { secrets: false }));
    }
    case "range": {
      const [base, head = "HEAD"] = rest;
      const problems = inspect([base, head], existsIn(base));
      for (const sha of git(["rev-list", `${base}..${head}`]).split("\n").filter(Boolean)) {
        if (attributionIn(git(["log", "-1", "--format=%B", sha]))) {
          problems.push(`commit ${sha.slice(0, 7)}: AI attribution line in the message (AGENTS.md).`);
        }
      }
      return report("PR guard", problems);
    }
    case "scan-tracked": {
      const hits = [];
      for (const path of git(["ls-files", "-z"]).split("\0").filter(Boolean)) {
        let text;
        try {
          text = readFileSync(`${root}/${path}`, "utf8");
        } catch {
          continue;
        }
        if (text.includes("\0")) continue;
        text.split(/\r?\n/).forEach((line, n) => {
          for (const name of secretsIn(line)) hits.push(`${path}:${n + 1} (${name})`);
        });
      }
      console.log(`secret-pattern hits in tracked files: ${hits.length}`);
      for (const h of hits) console.log(`  ${h}`);
      return 0;
    }
    default:
      console.error("usage: node scripts/guard.mjs staged | commit-msg <file> | protected [--base <rev>] | range <base> [head] | scan-tracked");
      return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
